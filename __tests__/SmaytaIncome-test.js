import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AppState, Share, Text as NativeText } from 'react-native';
import SmaytaIncomeScreen from '../src/screens/SmaytaIncomeScreen';
import SmaytaReceiptScreen from '../src/screens/SmaytaReceiptScreen';
import DriverDashboardScreen from '../src/screens/DriverDashboardScreen';
import { smayta, getSmaytaToken, SmaytaApiError } from '../src/utils/smayta-api';
import { toggleAmounts } from '../src/utils/smayta-privacy';

const mockNavigation = { navigate: jest.fn() };
let mockFocused = true;
let mockLang = 'es';
let mockDriver = { isOnline: true, isTracking: true };
const mockStore = {};
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useIsFocused: () => mockFocused,
    useFocusEffect: (effect) => require('react').useEffect(() => (mockFocused ? effect() : undefined), [effect, mockFocused]),
}));
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('../src/utils/storage', () => ({ getBool: (key) => mockStore[key], setBool: (key, value) => (mockStore[key] = value) }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => mockDriver }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => mockDriver }));
jest.mock('../src/contexts/OrderManagerContext', () => ({ useOrderManager: () => ({ allActiveOrders: [{}] }) }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => mockLang,
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require(`../translations/${mockLang}.json`));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}` }));
jest.mock('../src/utils/smayta-api', () => {
    class SmaytaApiError extends Error {
        constructor(status) {
            super('error');
            this.status = status;
        }
    }
    return { SmaytaApiError, getSmaytaToken: jest.fn(), smayta: { ingresos: jest.fn() } };
});
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    const { Pressable, Text } = require('react-native');
    return {
        BigButton: ({ title, onPress }) => (
            <Pressable onPress={onPress} testID={title}>
                <Text>{title}</Text>
            </Pressable>
        ),
        smaytaErrorMessage: () => 'Sin conexión',
    };
});
jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Spinner: View, Text, XStack: View, YStack: View, useTheme: () => ({}) };
});

const trip = {
    id: 'v1',
    reference: 'SGO-000123',
    day: '2026-12-24',
    accepted_at: '2026-12-24T08:50:00Z',
    started_at: '2026-12-24T09:00:00Z',
    delivered_at: '2026-12-24T09:40:00Z',
    from: 'Castelló',
    to: 'Vila-real',
    payment: 'cash',
    cash_collected: 24.2,
    km: 12.5,
    minutes: 40,
    company: false,
    earnings: { customer_total: 24.2, taxes: 4.2, price: 20, commission_rate: 10, commission: 2, withheld: 0, charge: 0, net: 18, adjusted: false },
    status: 'estimated',
};
const income = (over = {}) => ({
    period: 'day',
    from: '2026-12-24',
    to: '2026-12-24',
    previous: '2026-12-23',
    next: null,
    country: 'ES',
    currency_code: 'eur',
    company: false,
    trips_count: 1,
    pending_count: 0,
    estimated_count: 1,
    totals: { price: 20, commission: 2, withheld: 0, charge: 0, net: 18, taxes: 4.2 },
    km: { total: 12.5, missing: 0 },
    minutes: { total: 75, missing: 0 },
    days: [{ day: '2026-12-24', trips: 1, net: 18 }],
    trips: [trip],
    trips_more: false,
    transactions: [{ id: 'm1', at: '2026-12-24T09:41:00Z', kind: 'commission', amount: -6.2 }],
    ...over,
});
const none = { trips_count: 0, estimated_count: 0, trips: [], days: [], transactions: [], totals: { price: 0, commission: 0, withheld: 0, charge: 0, net: 0, taxes: 0 } };

const textOf = (tree) =>
    tree.root
        .findAllByType(NativeText)
        .map((node) => [node.props.children].flat().join(''))
        .join('\n');
const trees = [];
async function render(element) {
    let tree;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(element);
    });
    trees.push(tree);
    return tree;
}
const press = (tree, props) => ReactTestRenderer.act(async () => tree.root.findAll((n) => n.props.onPress && Object.entries(props).every(([k, v]) => n.props[k] === v))[0].props.onPress());

beforeEach(() => {
    jest.clearAllMocks();
    mockLang = 'es';
    mockFocused = true;
    mockDriver = { isOnline: true, isTracking: true };
    delete mockStore._smayta_hide_amounts;
    getSmaytaToken.mockReturnValue('token');
    smayta.ingresos.mockResolvedValue(income());
});

afterEach(() => ReactTestRenderer.act(async () => trees.splice(0).forEach((tree) => tree.unmount())));

describe('ingresos del conductor', () => {
    it('separa tarifa, comisión, impuestos y ganancia, y dice que es una estimación', async () => {
        const text = textOf(await render(<SmaytaIncomeScreen />));
        for (const part of [
            'Ganancia estimada',
            '18 EUR',
            'Tarifa sin impuestos',
            '20 EUR',
            '-2 EUR',
            'IVA que pagó el cliente',
            '4.2 EUR',
            '12,5 km',
            '1 h 15 min',
            'Castelló → Vila-real',
            'Comisión descontada',
        ])
            expect(text).toContain(part);
        expect(text).toContain('Smayta puede corregirla hasta que te la liquide');
        expect(text).not.toContain('missing');
    });

    it('solo deja de ser estimada cuando todo está liquidado y calculado', async () => {
        smayta.ingresos.mockResolvedValue(income({ estimated_count: 0, trips: [{ ...trip, status: 'paid' }] }));
        const paid = textOf(await render(<SmaytaIncomeScreen />));
        expect(paid).toContain('Ya liquidada');
        expect(paid).not.toContain('Ganancia estimada');
        smayta.ingresos.mockResolvedValue(income({ estimated_count: 0, trips_count: 2, pending_count: 1 }));
        const pending = textOf(await render(<SmaytaIncomeScreen />));
        expect(pending).toContain('Ganancia estimada');
        expect(pending).toContain('Viajes sin calcular todavía: 1');
    });

    it.each(['es', 'en', 'fr', 'ar'])('en Argelia habla de dinares, TVA y timbre, sin textos sin traducir (%s)', async (lang) => {
        mockLang = lang;
        smayta.ingresos.mockResolvedValue(income({ country: 'DZ', currency_code: 'dzd' }));
        const tree = await render(<SmaytaIncomeScreen />);
        const text = textOf(tree);
        expect(text).toContain('18 DZD');
        expect(text).not.toContain('EUR');
        expect(text).toContain(require(`../translations/${lang}.json`).Smayta.income.taxesDZ);
        expect(text).not.toMatch(/missing|\{\{/);
        const receipt = textOf(await render(<SmaytaReceiptScreen route={{ params: { trip, country: 'DZ', currency: 'dzd' } }} />));
        expect(receipt).not.toMatch(/missing|\{\{|EUR/);
    });

    it('oculta todos los importes, también para el lector de pantalla, y lo recuerda', async () => {
        const tree = await render(<SmaytaIncomeScreen />);
        await press(tree, { testID: 'amounts-toggle' });
        expect(textOf(tree)).not.toMatch(/\d EUR/);
        expect(tree.root.findAll((node) => /\d EUR/.test(node.props.accessibilityLabel ?? ''))).toHaveLength(0);
        expect(mockStore._smayta_hide_amounts).toBe(true);
        expect(textOf(await render(<SmaytaReceiptScreen route={{ params: { trip, country: 'ES', currency: 'eur' } }} />))).not.toMatch(/\d EUR/);
        expect(textOf(await render(<DriverDashboardScreen />))).not.toMatch(/\d EUR/);
        await ReactTestRenderer.act(async () => toggleAmounts());
        expect(textOf(tree)).toContain('18 EUR');
    });

    it('cambia de periodo, abre un día y no deja una respuesta atrasada', async () => {
        const tree = await render(<SmaytaIncomeScreen />);
        let late;
        smayta.ingresos.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
        await press(tree, { testID: 'period-week' });
        expect(smayta.ingresos).toHaveBeenLastCalledWith('week', null);
        // Mientras carga no quedan debajo las cifras del día.
        expect(textOf(tree)).not.toContain('18 EUR');
        smayta.ingresos.mockResolvedValue(income({ period: 'month', from: '2026-12-01', to: '2026-12-31', totals: { ...income().totals, net: 300 } }));
        await press(tree, { testID: 'period-month' });
        await ReactTestRenderer.act(async () => late(income({ period: 'week', totals: { ...income().totals, net: 77 } })));
        expect(textOf(tree)).toContain('300 EUR');
        expect(textOf(tree)).not.toContain('77 EUR');
        await press(tree, { testID: 'day-2026-12-24' });
        expect(smayta.ingresos).toHaveBeenLastCalledWith('day', '2026-12-24');
    });

    it('dice que la lista del día no está completa', async () => {
        expect(textOf(await render(<SmaytaIncomeScreen />))).not.toContain('últimos viajes');
        smayta.ingresos.mockResolvedValue(income({ trips_more: true, trips_count: 201 }));
        expect(textOf(await render(<SmaytaIncomeScreen />))).toContain('Aquí salen los 1 últimos viajes de 201');
    });

    it('sin viajes, sin conexión, servidor antiguo, sin cuenta, sin alta y de empresa', async () => {
        smayta.ingresos.mockResolvedValue(income(none));
        expect(textOf(await render(<SmaytaIncomeScreen />))).toContain('No entregaste ningún viaje este día.');

        smayta.ingresos.mockRejectedValueOnce(new SmaytaApiError(0));
        const failed = await render(<SmaytaIncomeScreen />);
        expect(textOf(failed)).toContain('No se han podido cargar tus ingresos');
        smayta.ingresos.mockResolvedValue(income());
        await press(failed, { testID: 'Reintentar' });
        expect(textOf(failed)).toContain('18 EUR');

        smayta.ingresos.mockRejectedValueOnce(new SmaytaApiError(404));
        expect(textOf(await render(<SmaytaIncomeScreen />))).toContain('aún no están disponibles en tu país');

        smayta.ingresos.mockResolvedValue(null);
        expect(textOf(await render(<SmaytaIncomeScreen />))).toContain('Cuando estés dado de alta');

        smayta.ingresos.mockResolvedValue(income({ company: true, trips: [{ ...trip, company: true, earnings: null, status: 'pending' }], transactions: [] }));
        const company = textOf(await render(<SmaytaIncomeScreen />));
        expect(company).toContain('empresa de transporte');
        expect(company).not.toMatch(/EUR|Ganancia/);

        getSmaytaToken.mockReturnValue(null);
        const out = await render(<SmaytaIncomeScreen />);
        await press(out, { testID: 'Entrar con mi cuenta de Smayta' });
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaAccount', { goal: 'income' });
    });

    it('el recibo lleva los datos del viaje, dice que no es factura y se comparte', async () => {
        const share = jest.spyOn(Share, 'share').mockResolvedValue({});
        const adjusted = { ...trip, earnings: { ...trip.earnings, adjusted: true, withheld: 1, net: 17 } };
        const tree = await render(<SmaytaReceiptScreen route={{ params: { trip: adjusted, country: 'ES', currency: 'eur' } }} />);
        const text = textOf(tree);
        for (const part of ['SGO-000123', 'Comisión de Smayta (10 %)', 'Otras retenciones', 'corrigió la tarifa', 'No es una factura', 'Ganancia estimada']) expect(text).toContain(part);
        await press(tree, { testID: 'Compartir con los importes' });
        const { message } = share.mock.calls[0][0];
        expect(message).toContain('Ganancia estimada: 17 EUR');
        expect(message).toContain('No es una factura');
    });
});

describe('inicio del conductor', () => {
    it('enseña lo de hoy y el estado, sin coordenadas', async () => {
        const text = textOf(await render(<DriverDashboardScreen />));
        for (const part of ['Disponible', 'Viajes en curso', 'Hoy', 'Ganancia estimada', '18 EUR']) expect(text).toContain(part);
        expect(text).not.toMatch(/Latitud|Longitud|Rumbo|Altitud|missing/);
    });

    it.each([
        ['ES', 'es', 'eur'],
        ['DZ', 'fr', 'dzd'],
        ['DZ', 'ar', 'dzd'],
    ])('%s (%s): cargando, con viajes, sin viajes, error y recuperado', async (country, lang, currency_code) => {
        mockLang = lang;
        const { common, DriverDashboardScreen: texts } = require(`../translations/${lang}.json`);
        const amount = (n) => `${n} ${currency_code.toUpperCase()}`;
        let arrive;
        smayta.ingresos.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
        const tree = await render(<DriverDashboardScreen />);
        const again = () => ReactTestRenderer.act(async () => AppState.addEventListener.mock.calls.at(-1)[1]('active'));
        // Cargando: lo dice y no enseña importes.
        expect(textOf(tree)).toContain(common.loading);
        expect(textOf(tree)).not.toContain(currency_code.toUpperCase());
        // Con viajes.
        await ReactTestRenderer.act(async () => arrive(income({ country, currency_code })));
        expect(textOf(tree)).toContain(amount(18));
        expect(textOf(tree)).not.toContain(common.loading);
        // Sin viajes.
        smayta.ingresos.mockResolvedValueOnce(income({ ...none, country, currency_code }));
        await again();
        expect(textOf(tree)).toContain(amount(0));
        expect(textOf(tree)).not.toContain(amount(18));
        // Error: se dice y no quedan importes.
        smayta.ingresos.mockRejectedValueOnce(new SmaytaApiError(500));
        await again();
        expect(textOf(tree)).toContain(texts.incomeError);
        expect(textOf(tree)).not.toContain(currency_code.toUpperCase());
        // Recuperado.
        smayta.ingresos.mockResolvedValueOnce(income({ country, currency_code }));
        await again();
        expect(textOf(tree)).toContain(amount(18));
        expect(textOf(tree)).not.toContain(texts.incomeError);
        expect(textOf(tree)).not.toMatch(/missing|undefined/);
    });

    it('un servidor sin ingresos no se queda cargando', async () => {
        smayta.ingresos.mockRejectedValue(new SmaytaApiError(404));
        const text = textOf(await render(<DriverDashboardScreen />));
        expect(text).not.toContain('Cargando');
        expect(text).not.toContain('No se han podido cargar');
    });

    it('avisa cuando la ubicación no se envía y cuando no está disponible', async () => {
        mockDriver = { isOnline: true, isTracking: false };
        expect(textOf(await render(<DriverDashboardScreen />))).toContain('Tu ubicación no se está enviando');
        mockDriver = { isOnline: false, isTracking: false };
        expect(textOf(await render(<DriverDashboardScreen />))).toContain('No te llegan viajes nuevos');
    });

    it('vuelve a cargar al volver a la app y al cambiar el día', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-24T22:58:30Z') });
        try {
            const tree = await render(<DriverDashboardScreen />);
            await ReactTestRenderer.act(async () => jest.advanceTimersByTime(60_000));
            expect(smayta.ingresos).toHaveBeenCalledTimes(1);
            smayta.ingresos.mockResolvedValue(income({ ...none, from: '2026-12-25', to: '2026-12-25' }));
            // Las 00:00 en España.
            await ReactTestRenderer.act(async () => jest.advanceTimersByTime(60_000));
            expect(smayta.ingresos).toHaveBeenCalledTimes(2);
            expect(textOf(tree)).not.toContain('18 EUR');
            await ReactTestRenderer.act(async () => AppState.addEventListener.mock.calls.forEach(([, onChange]) => onChange('active')));
            expect(smayta.ingresos).toHaveBeenCalledTimes(3);
            await ReactTestRenderer.act(async () => trees.splice(0).forEach((open) => open.unmount()));
        } finally {
            jest.useRealTimers();
        }
    });

    it('un fallo no deja cifras viejas y sin cuenta invita a entrar', async () => {
        smayta.ingresos.mockRejectedValue(new SmaytaApiError(500));
        expect(textOf(await render(<DriverDashboardScreen />))).toContain('No se han podido cargar tus ingresos de hoy.');
        getSmaytaToken.mockReturnValue(null);
        expect(textOf(await render(<DriverDashboardScreen />))).toContain('Entra con tu cuenta de Smayta');
    });
});

describe('Ingresos abiertos cuando cambia el día', () => {
    const until = async (now, minutes, check) => {
        const previousState = AppState.currentState;
        AppState.currentState = 'active';
        jest.useFakeTimers({ now: new Date(now) });
        try {
            await check(() => ReactTestRenderer.act(async () => jest.advanceTimersByTime(minutes * 60_000)));
        } finally {
            await ReactTestRenderer.act(async () => trees.splice(0).forEach((tree) => tree.unmount()));
            jest.useRealTimers();
            AppState.currentState = previousState;
        }
    };

    it.each([
        ['ES', 'day', '2026-07-24T21:58:30Z', ['2026-07-24', '2026-07-24'], ['2026-07-25', '2026-07-25']],
        ['DZ', 'day', '2026-07-24T22:58:30Z', ['2026-07-24', '2026-07-24'], ['2026-07-25', '2026-07-25']],
        // La semana empieza el lunes en España y el sábado en Argelia.
        ['ES', 'week', '2026-07-26T21:58:30Z', ['2026-07-20', '2026-07-26'], ['2026-07-27', '2026-08-02']],
        ['DZ', 'week', '2026-07-24T22:58:30Z', ['2026-07-18', '2026-07-24'], ['2026-07-25', '2026-07-31']],
        ['ES', 'month', '2026-07-31T21:58:30Z', ['2026-07-01', '2026-07-31'], ['2026-08-01', '2026-08-31']],
        ['DZ', 'month', '2026-07-31T22:58:30Z', ['2026-07-01', '2026-07-31'], ['2026-08-01', '2026-08-31']],
    ])('%s, %s: pasa al periodo nuevo a medianoche, una sola vez', async (country, period, start, [from, to], [newFrom, newTo]) => {
        await until(start, 1, async (minute) => {
            const base = { period, country, currency_code: country === 'DZ' ? 'dzd' : 'eur' };
            smayta.ingresos.mockResolvedValue(income({ ...base, from, to }));
            const tree = await render(<SmaytaIncomeScreen />);
            if (period !== 'day') await press(tree, { testID: `period-${period}` });
            smayta.ingresos.mockClear();
            await minute();
            expect(smayta.ingresos).not.toHaveBeenCalled();
            smayta.ingresos.mockResolvedValue(income({ ...base, ...none, from: newFrom, to: newTo }));
            await minute();
            expect(smayta.ingresos).toHaveBeenCalledTimes(1);
            expect(smayta.ingresos).toHaveBeenLastCalledWith(period, null);
            await minute();
            expect(smayta.ingresos).toHaveBeenCalledTimes(1);
        });
    });

    it('dentro de la misma semana, un día nuevo no recarga', async () => {
        await until('2026-07-22T21:58:30Z', 3, async (wait) => {
            smayta.ingresos.mockResolvedValue(income({ period: 'week', from: '2026-07-20', to: '2026-07-26' }));
            await render(<SmaytaIncomeScreen />);
            await wait();
            expect(smayta.ingresos).toHaveBeenCalledTimes(1);
        });
    });

    it('un día pasado se queda como está', async () => {
        await until('2026-07-24T21:58:30Z', 3, async (wait) => {
            smayta.ingresos.mockResolvedValue(income({ from: '2026-07-20', to: '2026-07-20', next: '2026-07-21' }));
            await render(<SmaytaIncomeScreen />);
            await wait();
            expect(smayta.ingresos).toHaveBeenCalledTimes(1);
        });
    });

    it('un día elegido por fecha que era hoy sigue siendo ese día', async () => {
        await until('2026-07-24T21:58:30Z', 2, async (wait) => {
            smayta.ingresos.mockResolvedValue(income({ from: '2026-07-23', to: '2026-07-23', next: '2026-07-24' }));
            const tree = await render(<SmaytaIncomeScreen />);
            smayta.ingresos.mockResolvedValue(income({ from: '2026-07-24', to: '2026-07-24' }));
            await press(tree, { accessibilityLabel: 'Periodo siguiente' });
            smayta.ingresos.mockResolvedValue(income({ from: '2026-07-24', to: '2026-07-24', next: '2026-07-25' }));
            await wait();
            expect(smayta.ingresos).toHaveBeenCalledTimes(3);
            expect(smayta.ingresos).toHaveBeenLastCalledWith('day', '2026-07-24');
        });
    });
});

describe('al volver con otra cuenta', () => {
    it.each([
        ['ES', 'Ingresos', SmaytaIncomeScreen],
        ['DZ', 'Ingresos', SmaytaIncomeScreen],
        ['ES', 'Inicio', DriverDashboardScreen],
        ['DZ', 'Inicio', DriverDashboardScreen],
    ])('%s, %s: no quedan los importes de la anterior ni mientras carga ni si falla', async (country, _name, Screen) => {
        const currency_code = country === 'DZ' ? 'dzd' : 'eur';
        const amount = `18 ${currency_code.toUpperCase()}`;
        smayta.ingresos.mockResolvedValue(income({ country, currency_code }));
        const tree = await render(<Screen />);
        expect(textOf(tree)).toContain(amount);
        const focus = (on) => {
            mockFocused = on;
            return ReactTestRenderer.act(async () => tree.update(<Screen />));
        };
        await focus(false);
        getSmaytaToken.mockReturnValue('otra');
        let fail;
        smayta.ingresos.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
        await focus(true);
        expect(textOf(tree)).not.toContain(amount);
        await ReactTestRenderer.act(async () => fail(new SmaytaApiError(0)));
        expect(textOf(tree)).not.toContain(amount);
        expect(textOf(tree)).not.toContain('Castelló');
    });
});
