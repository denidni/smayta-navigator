import React, { useCallback, useState } from 'react';
import { Alert, Platform, RefreshControl, ScrollView } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Button, Text, XStack, YStack } from 'tamagui';
import { translate, getLocale } from '../utils/localize';
import { toast } from '../utils/toast';
import { smayta, getSmaytaToken, type CheckItem, type CheckStatus, type MaintenanceKind, type MyVehicle } from '../utils/smayta-api';
import { formatMoney } from '../utils/smayta-order';
import { BigButton, Card, Chips, Field, smaytaErrorMessage } from '../components/SmaytaUi';

const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
const locale = () => INTL_LOCALE[getLocale()] ?? 'es-ES';
const day = (iso: string) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
const dateTime = (iso: string) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const km = (n: number) => `⁦${new Intl.NumberFormat(locale()).format(n)} km⁩`;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromYmd = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
};
const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);

const KINDS: MaintenanceKind[] = ['oil', 'inspection', 'tires', 'brakes', 'service', 'battery', 'repair', 'other'];
const TONE: Record<CheckStatus, 'success' | 'warning' | 'error'> = { ok: 'success', warning: 'warning', unfit: 'error' };

/**
 * «Mi vehículo»: la revisión antes de salir (bien o mal en cada punto de su
 * lista; frenos, luces o ruedas mal = no apto), los km, el mantenimiento con
 * el aviso del siguiente y el historial. Lo mismo que en la web
 * (docs/transporte-vehiculo.md del repo de Smayta).
 */
const SmaytaVehicleScreen = () => {
    const navigation = useNavigation();
    const [vehicle, setVehicle] = useState<MyVehicle | null>(null);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) {
            navigation.navigate('SmaytaAccount', { goal: 'signup' });
            return;
        }
        setLoading(true);
        try {
            setVehicle(await smayta.vehicle());
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [navigation]);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    return (
        <ScrollView refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />} keyboardShouldPersistTaps='handled'>
            <YStack p='$4' space='$4'>
                {vehicle && (
                    <>
                        <Summary vehicle={vehicle} />
                        <CheckForm vehicle={vehicle} onChange={setVehicle} />
                        <Maintenance vehicle={vehicle} onChange={setVehicle} />
                        {vehicle.checks.length > 1 && (
                            <Card>
                                <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                                    {translate('Smayta.vehicleCheck.history')}
                                </Text>
                                {vehicle.checks.slice(0, 10).map((c) => (
                                    <Text key={c.id} color='$textSecondary' fontSize='$3'>
                                        {dateTime(c.created_at)} · {translate(`Smayta.vehicleCheck.status.${c.status}`)}
                                        {c.km !== null ? ` · ${km(c.km)}` : ''}
                                        {c.failed.length ? ` · ${c.failed.map((f) => translate(`Smayta.vehicleCheck.item.${f}`)).join(', ')}` : ''}
                                    </Text>
                                ))}
                            </Card>
                        )}
                    </>
                )}
            </YStack>
        </ScrollView>
    );
};

const Summary = ({ vehicle }: { vehicle: MyVehicle }) => {
    const last = vehicle.last_check;
    return (
        <Card tone={last ? TONE[last.status] : 'info'}>
            <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                {last ? translate(`Smayta.vehicleCheck.status.${last.status}`) : translate('Smayta.vehicleCheck.noChecks')}
            </Text>
            {last && <Text color='$textPrimary'>{translate('Smayta.vehicleCheck.last', { date: dateTime(last.created_at) })}</Text>}
            {last && last.failed.length > 0 && (
                <Text color='$textPrimary'>{translate('Smayta.vehicleCheck.wrongItems', { items: last.failed.map((f) => translate(`Smayta.vehicleCheck.item.${f}`)).join(', ') })}</Text>
            )}
            {last?.status === 'unfit' && (
                <Text color='$errorText' fontWeight='bold'>
                    {translate('Smayta.vehicleCheck.unfitHint')}
                </Text>
            )}
            {vehicle.current_km !== null && <Text color='$textSecondary'>{translate('Smayta.vehicleCheck.currentKm', { km: km(vehicle.current_km) })}</Text>}
            {vehicle.due.map((d) => (
                <Text key={d.id} color={d.state === 'overdue' ? '$errorText' : '$warningText'} fontWeight='bold'>
                    {translate(`Smayta.vehicleCheck.kind.${d.kind}`)}: {translate(`Smayta.vehicleCheck.due.${d.state}`)}
                    {d.next_on ? ` · ${day(d.next_on)}` : ''}
                    {d.next_km !== null ? ` · ${km(d.next_km)}` : ''}
                </Text>
            ))}
        </Card>
    );
};

const CheckForm = ({ vehicle, onChange }: { vehicle: MyVehicle; onChange: (v: MyVehicle) => void }) => {
    const [items, setItems] = useState<Partial<Record<CheckItem, boolean>>>({});
    const [kmText, setKmText] = useState('');
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const complete = vehicle.checklist.every((k) => typeof items[k] === 'boolean');

    const save = async () => {
        setSaving(true);
        try {
            const v = await smayta.saveCheck({ items, km: vehicle.has_odometer ? num(kmText) : null, note: note.trim() || null });
            onChange(v);
            setItems({});
            setKmText('');
            setNote('');
            if (v.last_check?.status === 'unfit') toast.error(translate('Smayta.vehicleCheck.savedUnfit'));
            else toast.success(translate('Smayta.vehicleCheck.saved'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                {translate(vehicle.checked_today ? 'Smayta.vehicleCheck.checkAgain' : 'Smayta.vehicleCheck.checkTitle')}
            </Text>
            {vehicle.checklist.map((k) => (
                <YStack key={k} space='$1'>
                    <Text color='$textPrimary' fontWeight='bold'>
                        {translate(`Smayta.vehicleCheck.item.${k}`)}
                        {vehicle.critical.includes(k) ? ` · ${translate('Smayta.vehicleCheck.safety')}` : ''}
                    </Text>
                    <Chips
                        options={[
                            { value: 'ok', label: translate('Smayta.vehicleCheck.ok') },
                            { value: 'bad', label: translate('Smayta.vehicleCheck.bad') },
                        ]}
                        value={items[k] === undefined ? null : items[k] ? 'ok' : 'bad'}
                        onChange={(v) => setItems((p) => ({ ...p, [k]: v === 'ok' }))}
                    />
                </YStack>
            ))}
            <Button bg='transparent' onPress={() => setItems(Object.fromEntries(vehicle.checklist.map((k) => [k, true])))}>
                <Button.Text color='$primary' fontWeight='bold'>
                    {translate('Smayta.vehicleCheck.allOk')}
                </Button.Text>
            </Button>
            {vehicle.has_odometer && <Field label={translate('Smayta.vehicleCheck.km')} keyboardType='number-pad' value={kmText} onChangeText={setKmText} />}
            <Field label={translate('Smayta.vehicleCheck.note')} value={note} onChangeText={setNote} maxLength={1000} />
            <BigButton title={translate('Smayta.vehicleCheck.save')} onPress={save} loading={saving} disabled={!complete} />
        </Card>
    );
};

const DateField = ({ label, value, onChange, min, max, optional }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; optional?: boolean }) => {
    const [open, setOpen] = useState(false);
    return (
        <YStack space='$1'>
            <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                {label}
            </Text>
            <XStack space='$2' alignItems='center'>
                <Button flex={1} bg='$surface' borderWidth={1} borderColor='$borderColor' onPress={() => setOpen(true)}>
                    <Button.Text color='$textPrimary'>{value ? day(value) : translate('Smayta.vehicleCheck.chooseDate')}</Button.Text>
                </Button>
                {optional && !!value && (
                    <Button bg='transparent' onPress={() => onChange('')}>
                        <Button.Text color='$errorText'>✕</Button.Text>
                    </Button>
                )}
            </XStack>
            {open && (
                <DateTimePicker
                    value={value ? fromYmd(value) : min ? fromYmd(min) : new Date()}
                    minimumDate={min ? fromYmd(min) : undefined}
                    maximumDate={max ? fromYmd(max) : undefined}
                    mode='date'
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    onChange={(event, date) => {
                        setOpen(false);
                        if (event.type === 'dismissed' || !date) return;
                        onChange(ymd(date));
                    }}
                />
            )}
        </YStack>
    );
};

const Maintenance = ({ vehicle, onChange }: { vehicle: MyVehicle; onChange: (v: MyVehicle) => void }) => {
    const empty = { kind: 'oil' as MaintenanceKind, done_on: vehicle.today, km: '', cost: '', workshop: '', note: '', next_on: '', next_km: '' };
    const [form, setForm] = useState(empty);
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

    const save = async () => {
        setSaving(true);
        try {
            const v = await smayta.saveMaintenance({
                kind: form.kind,
                done_on: form.done_on,
                km: vehicle.has_odometer ? num(form.km) : null,
                cost: num(form.cost),
                workshop: form.workshop.trim() || null,
                note: form.note.trim() || null,
                next_on: form.next_on || null,
                next_km: vehicle.has_odometer ? num(form.next_km) : null,
            });
            onChange(v);
            setForm({ ...empty, done_on: v.today });
            setOpen(false);
            toast.success(translate('Smayta.vehicleCheck.maintenanceSaved'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const remove = (id: string) =>
        Alert.alert(translate('Smayta.vehicleCheck.deleteTitle'), '', [
            { text: translate('common.cancel'), style: 'cancel' },
            {
                text: translate('Smayta.vehicleCheck.delete'),
                style: 'destructive',
                onPress: async () => {
                    try {
                        onChange(await smayta.deleteMaintenance(id));
                    } catch (err) {
                        toast.error(smaytaErrorMessage(err));
                    }
                },
            },
        ]);

    return (
        <Card>
            <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                {translate('Smayta.vehicleCheck.maintenance')}
            </Text>
            {!open && <BigButton tone='info' title={translate('Smayta.vehicleCheck.addMaintenance')} onPress={() => setOpen(true)} />}
            {open && (
                <YStack space='$2'>
                    <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                        {translate('Smayta.vehicleCheck.whatDone')}
                    </Text>
                    <Chips options={KINDS.map((k) => ({ value: k, label: translate(`Smayta.vehicleCheck.kind.${k}`) }))} value={form.kind} onChange={(kind) => set({ kind })} />
                    <DateField label={translate('Smayta.vehicleCheck.date')} value={form.done_on} max={vehicle.today} onChange={(done_on) => set({ done_on })} />
                    {vehicle.has_odometer && <Field label={translate('Smayta.vehicleCheck.km')} keyboardType='number-pad' value={form.km} onChangeText={(v) => set({ km: v })} />}
                    <Field label={translate('Smayta.vehicleCheck.cost')} keyboardType='decimal-pad' value={form.cost} onChangeText={(v) => set({ cost: v })} />
                    <Field label={translate('Smayta.vehicleCheck.workshop')} value={form.workshop} maxLength={200} onChangeText={(v) => set({ workshop: v })} />
                    <Field label={translate('Smayta.vehicleCheck.note')} value={form.note} maxLength={1000} onChangeText={(v) => set({ note: v })} />
                    <DateField label={translate('Smayta.vehicleCheck.nextOn')} value={form.next_on} min={form.done_on} optional onChange={(next_on) => set({ next_on })} />
                    {vehicle.has_odometer && (
                        <Field label={translate('Smayta.vehicleCheck.nextKm')} keyboardType='number-pad' value={form.next_km} onChangeText={(v) => set({ next_km: v })} hint={translate('Smayta.vehicleCheck.nextHint')} />
                    )}
                    <BigButton title={translate('Smayta.vehicleCheck.saveMaintenance')} onPress={save} loading={saving} disabled={!form.done_on} />
                    <Button bg='transparent' onPress={() => setOpen(false)}>
                        <Button.Text color='$textSecondary'>{translate('common.cancel')}</Button.Text>
                    </Button>
                </YStack>
            )}
            {vehicle.maintenance.length === 0 && !open && <Text color='$textSecondary'>{translate('Smayta.vehicleCheck.noMaintenance')}</Text>}
            {vehicle.maintenance.map((m) => (
                <XStack key={m.id} justifyContent='space-between' alignItems='center' borderTopWidth={1} borderColor='$borderColor' pt='$2'>
                    <YStack flex={1}>
                        <Text color='$textPrimary' fontWeight='bold'>
                            {translate(`Smayta.vehicleCheck.kind.${m.kind}`)} · {day(m.done_on)}
                        </Text>
                        <Text color='$textSecondary' fontSize='$3'>
                            {[
                                m.km !== null ? km(m.km) : null,
                                m.cost !== null && m.currency_code ? formatMoney(m.cost, m.currency_code.toUpperCase()) : null,
                                m.workshop,
                                m.next_on || m.next_km !== null
                                    ? `${translate('Smayta.vehicleCheck.next')} ${[m.next_on ? day(m.next_on) : null, m.next_km !== null ? km(m.next_km) : null].filter(Boolean).join(' / ')}`
                                    : null,
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </Text>
                    </YStack>
                    <Button bg='transparent' onPress={() => remove(m.id)}>
                        <Button.Text color='$errorText'>{translate('Smayta.vehicleCheck.delete')}</Button.Text>
                    </Button>
                </XStack>
            ))}
        </Card>
    );
};

export default SmaytaVehicleScreen;
