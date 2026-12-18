jest.mock('../src/utils/pick-pdf', () => ({ pickPdf: jest.fn(), removePickedPdf: jest.fn() }));
jest.mock('../src/components/IdentityGuidedCapture', () => ({ LicenseGuidedCapture: 'GuidedLicense' }));
jest.mock('../src/utils/driving-license-pdf', () => ({ saveDrivingLicensePdf: jest.fn(), removeDrivingLicensePdf: jest.fn() }));
import React from 'react';
import Renderer from 'react-test-renderer';
let mockCountry = 'ES';
const mockSave = jest.fn();
const mockFleets = jest.fn();
const mockContacts = jest.fn(() => Promise.resolve({ activo: false, telefono: null, confirmado: false }));
const mockSendCode = jest.fn();
const mockConfirm = jest.fn();
const mockMe = jest.fn();
jest.mock('../src/utils', () => ({ config: (key, fallback) => (key === 'DEFAULT_COUNTRY' ? mockCountry : fallback) }));
jest.mock('../src/utils/localize', () => ({ translate: (key) => key, getLocale: () => 'es' }));
jest.mock('../src/utils/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/utils/smayta-api', () => ({ smayta: { saveTransportista: (...args) => mockSave(...args), me: (...args) => mockMe(...args), fleets: (...args) => mockFleets(...args), accountContacts: (...args) => mockContacts(...args), sendContactCode: (...args) => mockSendCode(...args), confirmContact: (...args) => mockConfirm(...args) }, getSmaytaToken: () => null, smaytaWebCountry: () => 'es', smaytaWebSignedInUrl: jest.fn() }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}), useFocusEffect: jest.fn() }));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('tamagui', () => {
    const React = require('react');
    const UI = ({ children, ...props }) => React.createElement('ui', props, children);
    const Button = Object.assign(UI, { Text: UI });
    return { Button, Spinner: UI, Text: UI, XStack: UI, YStack: UI };
});
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    return {
        BigButton: (props) => React.createElement('big-button', props),
        Card: ({ children }) => React.createElement('card', {}, children),
        Chips: (props) => React.createElement('chips', props),
        Field: (props) => React.createElement('field', props),
        pickPhoto: jest.fn(),
        smaytaErrorMessage: () => 'Error',
    };
});
const { SignUp } = require('../src/screens/SmaytaDriverScreen');

const byTestID = (app, id) => app.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string' ? false : n.props.testID === id);
const one = (app, id) => app.root.find((n) => n.props.testID === id && (n.type === 'big-button' || n.type === 'field' || typeof n.type === 'string'));
const field = (app, label) => app.root.findAllByType('field').find((f) => f.props.label === label);

async function render() {
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<SignUp onDone={jest.fn()} />);
    });
    return app;
}

beforeEach(() => {
    mockSave.mockReset();
    mockMe.mockReset();
    mockMe.mockResolvedValue({ first_name: 'Ensayo', last_name: 'Ficticio', phone: '+34699000001' });
});

test.each(['ES', 'DZ'])('el alta conserva %s y no ofrece cambiar de mercado', async (country) => {
    mockCountry = country;
    const app = await render();
    try {
        const value = byTestID(app, 'smayta-driver-country')[0];
        expect(value.props.children).toBe('Smayta.driver.country' + country);
        expect(value.props.onPress).toBeUndefined();
        expect(app.root.findAllByType('chips')).toHaveLength(0);
        expect(field(app, 'Smayta.account.phone').props.placeholder).toBe(country === 'DZ' ? '+213 600 000 000' : '+34 600 000 000');
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('España: ciudad, perfil de Uber, condiciones y alta con el vehículo del perfil', async () => {
    mockCountry = 'ES';
    mockSave.mockResolvedValue({ country: 'ES', status: 'pending' });
    const app = await render();
    try {
        // Nombre y teléfono salen de la cuenta; falta la ciudad.
        expect(field(app, 'Smayta.driver.fullName').props.value).toBe('Ensayo Ficticio');
        expect(one(app, 'signup-next').props.disabled).toBe(true);
        await Renderer.act(async () => field(app, 'Smayta.signup.city').props.onChangeText('Alicante'));
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());

        // Los siete perfiles de España y ninguno de Argelia.
        const profiles = app.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('signup-profile-') && typeof n.props.onPress === 'function');
        const keys = [...new Set(profiles.map((n) => n.props.testID))];
        expect(keys).toHaveLength(7);
        expect(keys.some((k) => k.includes('dz_'))).toBe(false);
        await Renderer.act(async () => profiles.find((n) => n.props.testID === 'signup-profile-vtc_owner').props.onPress());
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());

        // Coche: solo la matrícula, sin elegir vehículo.
        expect(app.root.findAllByType('chips')).toHaveLength(0);
        await Renderer.act(async () => field(app, 'Smayta.driver.plate').props.onChangeText('0000ZZZ'));
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());
        await Renderer.act(async () => one(app, 'signup-accept').props.onPress());

        expect(mockSave).toHaveBeenCalledWith(
            expect.objectContaining({ country: 'ES', city: 'Alicante', work_profile: 'vtc_owner', vehicle_kind: 'car', vehicle_plate: '0000ZZZ', accept_conditions: true })
        );
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Argelia: perfiles de Yassir y Yalidine; con varios vehículos hay que elegir', async () => {
    mockCountry = 'DZ';
    mockSave.mockResolvedValue({ country: 'DZ', status: 'pending' });
    const app = await render();
    try {
        await Renderer.act(async () => field(app, 'Smayta.signup.city').props.onChangeText('Oran'));
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());
        const profiles = app.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('signup-profile-') && typeof n.props.onPress === 'function');
        expect([...new Set(profiles.map((n) => n.props.testID))]).toHaveLength(5);
        await Renderer.act(async () => profiles.find((n) => n.props.testID === 'signup-profile-dz_parcels_intercity').props.onPress());
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());

        const chips = app.root.findByType('chips');
        expect(chips.props.options.map((o) => o.value)).toEqual(['van', 'truck']);
        expect(one(app, 'signup-next').props.disabled).toBe(true);
        await Renderer.act(async () => chips.props.onChange('truck'));
        await Renderer.act(async () => one(app, 'signup-next').props.onPress());
        await Renderer.act(async () => one(app, 'signup-accept').props.onPress());
        expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ country: 'DZ', work_profile: 'dz_parcels_intercity', vehicle_kind: 'truck' }));
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('la lista de pasos cuenta lo que falta y marca lo hecho', async () => {
    const { DriverSteps } = require('../src/screens/SmaytaDriverScreen');
    const me = {
        name: 'Ensayo Ficticio',
        identity: 'pending',
        identity_required: true,
        required_documents: ['driving_license', 'driver_card'],
        documents: [{ kind: 'driving_license', status: 'pending' }],
        missing: ['iban'],
    };
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<DriverSteps me={me} />);
    });
    try {
        const steps = app.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('driver-step-') && n.type === 'ui');
        expect(steps.map((n) => n.props.testID)).toEqual(['driver-step-terms', 'driver-step-identity', 'driver-step-driving_license', 'driver-step-driver_card', 'driver-step-vehicle', 'driver-step-payout']);
        const texts = app.root.findAll((n) => n.type === 'ui' && n.props.children === 'Smayta.signup.stepsLeft');
        expect(texts).toHaveLength(1);
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('DriverSteps: con la cuenta bancaria en revisión, los datos de cobro cuentan como hechos', async () => {
    const { DriverSteps } = require('../src/screens/SmaytaDriverScreen');
    const me = {
        name: 'Ensayo Ficticio',
        identity: 'pending',
        identity_required: true,
        required_documents: ['driving_license'],
        documents: [{ kind: 'driving_license', status: 'pending' }],
        missing: ['holder_name', 'iban'],
        payout_in_review: true,
        vehicle_kind: 'bicycle',
        vehicle_plate: null,
    };
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<DriverSteps me={me} />);
    });
    try {
        expect(app.root.findAll((n) => n.type === 'ui' && n.props.children === 'Smayta.signup.stepsDone')).toHaveLength(1);
        expect(app.root.findAll((n) => n.type === 'ui' && n.props.children === 'Smayta.signup.stepsLeft')).toHaveLength(0);
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Mi cuenta: solo cuentan los documentos que faltan por subir, no los que esperan revisión', () => {
    const { documentsToUpload } = require('../src/utils/work-profiles');
    const base = { required_documents: ['driving_license', 'alta_fiscal', 'vehicle_insurance'] };
    expect(documentsToUpload({ ...base, documents: [{ kind: 'driving_license', status: 'pending' }, { kind: 'alta_fiscal', status: 'approved' }] })).toBe(1);
    expect(documentsToUpload({ ...base, documents: [{ kind: 'driving_license', status: 'rejected' }, { kind: 'alta_fiscal', status: 'pending' }, { kind: 'vehicle_insurance', status: 'pending' }] })).toBe(1);
    expect(documentsToUpload({ ...base, documents: [{ kind: 'driving_license', status: 'pending' }, { kind: 'alta_fiscal', status: 'pending' }, { kind: 'vehicle_insurance', status: 'pending' }] })).toBe(0);
});

test('Textos con plural: «1 paso» y «1 documento» en los cuatro idiomas', () => {
    for (const lang of ['es', 'en', 'fr', 'ar']) {
        const t = require(`../translations/${lang}.json`);
        const flat = JSON.stringify(t);
        expect(flat).toContain('"stepsLeft":{"one"');
        expect(flat).toContain('"driverPending":{"one"');
        expect(flat).toContain('"driverReviewing"');
    }
});

test('Pasos del alta: cada uno con su estado y se abre al tocarlo', async () => {
    const { DriverSteps, driverSteps } = require('../src/screens/SmaytaDriverScreen');
    const me = {
        name: 'Ensayo Ficticio',
        city: 'Ciudad Ficticia',
        work_profile: 'fleet_delivery',
        identity: 'rejected',
        identity_required: true,
        required_documents: ['driving_license', 'alta_fiscal', 'vehicle_insurance'],
        missing_documents: ['driving_license', 'alta_fiscal', 'vehicle_insurance'],
        documents: [
            { kind: 'driving_license', status: 'pending' },
            { kind: 'alta_fiscal', status: 'rejected' },
        ],
        vehicle_kind: 'motorbike',
        vehicle_plate: null,
        missing: [],
    };
    expect(driverSteps(me).map((s) => [s.key, s.state])).toEqual([
        ['terms', 'done'],
        ['identity', 'fix'],
        ['driving_license', 'review'],
        ['alta_fiscal', 'fix'],
        ['vehicle_insurance', 'todo'],
        ['vehicle', 'todo'],
        ['payout', 'done'],
    ]);
    const onOpen = jest.fn();
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<DriverSteps me={me} onOpen={onOpen} />);
    });
    try {
        expect(app.root.findAll((n) => n.props.testID === 'driver-steps-where' && n.type === 'ui')[0].props.children).toBe('Ciudad Ficticia · Smayta.signup.profiles.fleet_delivery.title  ⌄');
        const row = app.root.findAll((n) => n.props.testID === 'driver-open-alta_fiscal' && typeof n.props.onPress === 'function')[0];
        await Renderer.act(async () => row.props.onPress());
        expect(onOpen).toHaveBeenCalledWith('alta_fiscal');
        const terms = app.root.findAll((n) => n.props.testID === 'driver-open-terms' && 'disabled' in n.props)[0];
        expect(terms.props.disabled).toBe(true);
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Pasos del alta: «Siguiente paso recomendado» en el primero por hacer', async () => {
    const { DriverSteps } = require('../src/screens/SmaytaDriverScreen');
    const me = {
        name: 'Ensayo Ficticio',
        city: null,
        work_profile: null,
        identity: 'pending',
        identity_required: true,
        required_documents: ['driving_license'],
        missing_documents: ['driving_license'],
        documents: [],
        vehicle_kind: 'bicycle',
        vehicle_plate: null,
        missing: ['iban'],
    };
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<DriverSteps me={me} />);
    });
    try {
        const labels = app.root.findAll((n) => n.type === 'ui' && n.props.children === 'Smayta.signup.nextRecommended');
        expect(labels).toHaveLength(1);
        expect(app.root.findAll((n) => n.props.testID === 'driver-steps-where' && n.type === 'ui')[0].props.children).toBe('Smayta.signup.registrationChange');
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Cambiar ciudad y perfil: guarda solo ciudad, perfil y vehículo', async () => {
    const { ChangeRegistration } = require('../src/screens/SmaytaDriverScreen');
    mockSave.mockReset();
    mockSave.mockResolvedValue({ id: 'trsp_ficticio' });
    const onSaved = jest.fn();
    const me = { country: 'ES', city: 'Ciudad Ficticia', work_profile: 'fleet_delivery', vehicle_kind: 'bicycle', vehicle_plate: null };
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<ChangeRegistration me={me} onSaved={onSaved} />);
    });
    try {
        const confirm = () => app.root.findAll((n) => n.props.testID === 'registration-confirm')[0];
        expect(confirm().props.disabled).toBe(true);
        const vtc = app.root.findAll((n) => n.props.testID === 'registration-profile-vtc_employee' && typeof n.props.onPress === 'function')[0];
        await Renderer.act(async () => vtc.props.onPress());
        const plate = app.root.findAll((n) => n.props.testID === 'registration-plate')[0];
        await Renderer.act(async () => plate.props.onChangeText('0000AAA'));
        expect(confirm().props.disabled).toBe(false);
        await Renderer.act(async () => confirm().props.onPress());
        expect(mockSave).toHaveBeenCalledWith({ city: 'Ciudad Ficticia', work_profile: 'vtc_employee', vehicle_kind: 'car', vehicle_plate: '0000AAA' });
        expect(onSaved).toHaveBeenCalledWith({ id: 'trsp_ficticio' });
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Reparto con flota: paso «Elige tu flota» sin datos de cobro, y elegirla la pide', async () => {
    const { DriverSteps, ChooseFleet, driverSteps } = require('../src/screens/SmaytaDriverScreen');
    const base = {
        name: 'Ensayo Ficticio',
        city: 'Ciudad Ficticia',
        work_profile: 'fleet_delivery',
        identity: 'approved',
        identity_required: true,
        required_documents: ['social_security'],
        missing_documents: ['social_security'],
        documents: [],
        vehicle_kind: 'bicycle',
        vehicle_plate: null,
        missing: [],
    };
    const keys = (me) => driverSteps(me).map((x) => [x.key, x.state]);
    expect(keys({ ...base, fleet: { profile: true, requested: null, joined: null } })).toEqual([
        ['terms', 'done'],
        ['identity', 'done'],
        ['fleet', 'todo'],
        ['social_security', 'todo'],
        ['vehicle', 'done'],
    ]);
    const flota = { id: 'trem_ficticia', name: 'Flota Ficticia', city: 'Ciudad Ficticia', phone: null, email: null };
    expect(keys({ ...base, fleet: { profile: true, requested: flota, joined: null } })[2]).toEqual(['fleet', 'review']);
    // Sin perfil de flota, sigue el paso de cobro.
    expect(keys({ ...base, work_profile: null, fleet: { profile: false, requested: null, joined: null } }).map((x) => x[0])).toContain('payout');

    mockFleets.mockReset();
    mockFleets.mockResolvedValue([flota]);
    mockSave.mockReset();
    mockSave.mockResolvedValue({ id: 'trsp_ficticio' });
    const onSaved = jest.fn();
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<ChooseFleet me={{ ...base, fleet: { profile: true, requested: null, joined: null } }} onSaved={onSaved} />);
    });
    try {
        const card = app.root.findAll((n) => n.props.testID === 'fleet-trem_ficticia' && typeof n.props.onPress === 'function')[0];
        await Renderer.act(async () => card.props.onPress());
        expect(mockSave).toHaveBeenCalledWith({ fleet_request_id: 'trem_ficticia' });
        expect(onSaved).toHaveBeenCalledWith({ id: 'trsp_ficticio' });
    } finally {
        await Renderer.act(async () => app.unmount());
    }
    expect(DriverSteps).toBeDefined();
});

test('Documento enviado: «Gracias» y el siguiente paso por hacer', async () => {
    const { DocumentSent } = require('../src/screens/SmaytaDriverScreen');
    const me = {
        name: 'Ensayo Ficticio',
        city: 'Ciudad Ficticia',
        work_profile: null,
        identity: 'approved',
        identity_required: true,
        required_documents: ['alta_fiscal', 'goods_insurance'],
        missing_documents: ['alta_fiscal', 'goods_insurance'],
        documents: [{ kind: 'alta_fiscal', status: 'pending' }],
        vehicle_kind: 'bicycle',
        vehicle_plate: null,
        missing: ['iban'],
    };
    const onNext = jest.fn();
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<DocumentSent me={me} kind='alta_fiscal' onNext={onNext} onDone={jest.fn()} />);
    });
    try {
        const next = app.root.findAll((n) => n.props.testID === 'driver-sent-next')[0];
        expect(next.props.title).toBe('Smayta.documents.goods_insurance');
        await Renderer.act(async () => next.props.onPress());
        expect(onNext).toHaveBeenCalledWith('goods_insurance');
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});

test('Teléfono del alta: con códigos en marcha, se confirma antes de seguir', async () => {
    const { PhoneConfirm, samePhone } = require('../src/screens/SmaytaDriverScreen');
    expect(samePhone('+34 600 000 001', '600000001')).toBe(true);
    expect(samePhone('600000001', '600000002')).toBe(false);
    expect(samePhone('+213600000001', '+34600000001')).toBe(false);
    // El prefijo escrito sin «+» ni «00» no se repite.
    expect(samePhone('34600000001', '+34600000001')).toBe(true);
    expect(samePhone('34 600 000 001', '600000001')).toBe(true);
    mockContacts.mockReset();
    mockContacts.mockResolvedValueOnce({ activo: true, telefono: '600000001', confirmado: false }).mockResolvedValue({ activo: true, telefono: '600000001', confirmado: true });
    mockSendCode.mockReset();
    mockSendCode.mockResolvedValue(undefined);
    mockConfirm.mockReset();
    mockConfirm.mockResolvedValue({ confirmado: true });
    const states = [];
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<PhoneConfirm phone='600000001' onState={(v) => states.push(v)} />);
    });
    try {
        expect(states[states.length - 1]).toBe(false);
        const send = app.root.findAll((n) => n.props.testID === 'signup-phone-send')[0];
        await Renderer.act(async () => send.props.onPress());
        expect(mockSendCode).toHaveBeenCalledWith({ telefono: '600000001', pais: 'es' });
        const input = app.root.findAll((n) => n.props.testID === 'signup-phone-code')[0];
        await Renderer.act(async () => input.props.onChangeText('123456'));
        const check = app.root.findAll((n) => n.props.testID === 'signup-phone-check')[0];
        await Renderer.act(async () => check.props.onPress());
        expect(mockConfirm).toHaveBeenCalledWith({ telefono: '600000001', pais: 'es' }, '123456');
        expect(states[states.length - 1]).toBe(true);
    } finally {
        await Renderer.act(async () => app.unmount());
    }
    // Sin códigos en el servidor no se pide.
    mockContacts.mockReset();
    mockContacts.mockResolvedValue({ activo: false, telefono: null, confirmado: false });
    const off = [];
    await Renderer.act(async () => {
        app = Renderer.create(<PhoneConfirm phone='600000001' onState={(v) => off.push(v)} />);
    });
    expect(off[off.length - 1]).toBe(true);
    await Renderer.act(async () => app.unmount());
});

test('Teléfono del alta: si no se sabe si hay códigos, no deja seguir', async () => {
    const { PhoneConfirm } = require('../src/screens/SmaytaDriverScreen');
    mockContacts.mockReset();
    mockContacts.mockRejectedValueOnce(new Error('red')).mockResolvedValue({ activo: true, telefono: '+34600000001', confirmado: true });
    const states = [];
    let app;
    await Renderer.act(async () => {
        app = Renderer.create(<PhoneConfirm phone='600000001' onState={(v) => states.push(v)} />);
    });
    try {
        expect(states).not.toContain(true);
        const retry = app.root.findAll((n) => n.props.testID === 'signup-phone-retry')[0];
        await Renderer.act(async () => retry.props.onPress());
        expect(states[states.length - 1]).toBe(true);
    } finally {
        await Renderer.act(async () => app.unmount());
    }
});
