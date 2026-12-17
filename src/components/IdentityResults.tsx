import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { ageOn, countryKey, identityChecks, shortDate, textFields, type CheckState } from '../utils/identity-result';
import { translate } from '../utils/localize';
import type { GuidedResult } from './IdentityGuidedCapture';
import { SMAYTA_ORANGE } from './IdentityGuidedCapture';

/**
 * Pantalla «Resultados» al terminar la captura guiada: cabecera con el nombre,
 * el retrato y tres iconos de estado, y cinco pestañas (resultado general,
 * datos de texto, imágenes, comprobaciones de seguridad y comprobaciones).
 * La misma información la ve Smayta en el panel. Cada marca dice solo lo que
 * de verdad se ha comprobado: ✓, ✗ o — (sin comprobar; lo revisa una persona).
 */

const BG = '#1E1F24';
const TEXT = '#F2F2F4';
const MUTED = '#9C9CA6';
const GREEN = '#22A04B';
const RED = '#E5484D';
const TABS = ['general', 'text', 'images', 'security', 'checks'] as const;
type Tab = (typeof TABS)[number];

export function StateMark({ state, size = 18 }: { state: CheckState; size?: number }) {
    const label = translate(`IdentityFlow.results.state.${state}`);
    if (state === 'unchecked') return <Text accessibilityLabel={label} style={[styles.dash, { fontSize: size }]}>—</Text>;
    return <Svg accessibilityLabel={label} width={size} height={size} viewBox='0 0 24 24'>
        {state === 'ok'
            ? <Path d='M4 12.5l5 5L20 6' stroke={GREEN} strokeWidth={2.6} fill='none' strokeLinecap='round' strokeLinejoin='round' />
            : <Path d='M6 6l12 12M18 6L6 18' stroke={RED} strokeWidth={2.6} strokeLinecap='round' />}
    </Svg>;
}

function StatusIcon({ state, kind }: { state: CheckState; kind: 'overall' | 'liveness' | 'faceMatch' }) {
    const color = state === 'ok' ? GREEN : state === 'failed' ? RED : MUTED;
    return <View accessibilityLabel={`${translate(`IdentityFlow.results.${kind}`)}: ${translate(`IdentityFlow.results.state.${state}`)}`}
        style={styles.statusIcon} testID={`identity-status-${kind}-${state}`}>
        <Svg width={26} height={26} viewBox='0 0 26 26'>
            {kind === 'overall' && <>
                <Circle cx={13} cy={13} r={12} fill={color} />
                {state === 'ok' ? <Path d='M7 13.5l4 4 8-9' stroke='#FFFFFF' strokeWidth={2.4} fill='none' strokeLinecap='round' strokeLinejoin='round' />
                    : state === 'failed' ? <Path d='M8.5 8.5l9 9M17.5 8.5l-9 9' stroke='#FFFFFF' strokeWidth={2.4} strokeLinecap='round' />
                        : <Path d='M8 13h10' stroke='#FFFFFF' strokeWidth={2.4} strokeLinecap='round' />}
            </>}
            {kind === 'liveness' && <Path d='M13 3c5 0 7 4 7 9s-3 11-7 11-7-6-7-11 2-9 7-9z M10 11h.01 M16 11h.01 M10.5 17q2.5 2 5 0'
                stroke={MUTED} strokeWidth={1.8} fill='none' strokeLinecap='round' />}
            {kind === 'faceMatch' && <Path d='M8 4H4v4 M18 4h4v4 M8 22H4v-4 M18 22h4v-4 M13 7c3 0 4.5 2.5 4.5 5.5S15.5 19 13 19s-4.5-3.5-4.5-6.5S10 7 13 7z'
                stroke={MUTED} strokeWidth={1.8} fill='none' strokeLinecap='round' />}
        </Svg>
        {kind !== 'overall' && <View style={[styles.badge, { backgroundColor: color }]} />}
    </View>;
}

function Row({ label, value, state, valueOk }: { label: string; value?: string; state?: CheckState; valueOk?: boolean }) {
    return <View style={styles.row}>
        <Text style={styles.rowLabel}>{label}</Text>
        {value !== undefined && <Text style={[styles.rowValue, valueOk && { color: GREEN }]} selectable>{value}</Text>}
        {state && <View style={styles.rowMark}><StateMark state={state} /></View>}
    </View>;
}

function Section({ title }: { title: string }) {
    return <Text style={styles.section}>{title}</Text>;
}

function Picture({ uri, label, wide }: { uri?: string; label: string; wide?: boolean }) {
    if (!uri) return null;
    return <View style={styles.picture}>
        <Image accessibilityLabel={label} source={{ uri }} resizeMode='contain' style={wide ? styles.pictureWide : styles.pictureTall} />
        <Text style={styles.pictureLabel}>{label}</Text>
    </View>;
}

export function IdentityResults({ result, documentType, onBack, footer }: {
    result: GuidedResult;
    documentType: string;
    onBack: () => void;
    footer?: React.ReactNode;
}) {
    const [tab, setTab] = useState<Tab>('general');
    const { mrz } = result;
    const assessments = [result.front.assessment, result.back?.assessment, result.selfie.assessment].filter((a, i) => i !== 1 || result.back);
    const input = { mrz, documentType, frontText: result.frontText, assessments, liveness: result.liveness.passed };
    const checks = identityChecks(input);
    const fields = textFields(input);
    const name = mrz ? `${mrz.surname} ${mrz.given_names}`.trim().toUpperCase() : null;
    const age = ageOn(mrz?.birth_date ?? null);
    const country = countryKey(mrz?.issuing_country);
    const fieldLabel = (key: string) => translate(`IdentityFlow.results.fields.${key}`);

    return <View style={styles.screen} testID='identity-results'>
        <View style={styles.top}>
            <Pressable accessibilityRole='button' accessibilityLabel={translate('IdentityFlow.results.back')} onPress={onBack} hitSlop={12}>
                <Svg width={24} height={24} viewBox='0 0 24 24'><Path d='M20 12H5m6-6-6 6 6 6' stroke={TEXT} strokeWidth={2} fill='none' strokeLinecap='round' strokeLinejoin='round' /></Svg>
            </Pressable>
            <Text style={styles.topTitle}>{translate('IdentityFlow.results.title')}</Text>
        </View>
        <View style={styles.header}>
            <View style={{ flex: 1 }}>
                {name ? <Text style={styles.name}>{name}</Text> : null}
                {mrz?.sex && age !== null ? <Text style={styles.subtitle}>{translate('IdentityFlow.results.sexAge',
                    { sex: translate(`IdentityFlow.results.sex.${mrz.sex}`), age })}</Text> : null}
                <View style={styles.statusRow}>
                    <StatusIcon kind='overall' state={checks.overall} />
                    <StatusIcon kind='liveness' state={checks.liveness} />
                    <StatusIcon kind='faceMatch' state={checks.faceMatch} />
                </View>
            </View>
            {result.portrait ? <Image accessibilityLabel={translate('IdentityFlow.results.images.portrait')} source={{ uri: result.portrait.uri }} style={styles.portrait} /> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} contentContainerStyle={{ paddingHorizontal: 8 }}>
            {TABS.map(key => <Pressable key={key} accessibilityRole='tab' accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)}
                style={[styles.tab, tab === key && styles.tabActive]} testID={`identity-tab-${key}`}>
                <Text style={[styles.tabText, tab === key && { color: TEXT }]}>{translate(`IdentityFlow.results.tabs.${key}`).toUpperCase()}</Text>
            </Pressable>)}
        </ScrollView>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body}>
            {tab === 'general' && <>
                {!mrz && <Text style={styles.note}>{translate('IdentityFlow.results.noMrz')}</Text>}
                {mrz && <>
                    <Row label={fieldLabel('birthDate')} value={shortDate(mrz.birth_date)} />
                    <Row label={fieldLabel('nationality')} value={countryKey(mrz.nationality) ? translate(countryKey(mrz.nationality)!) : mrz.nationality} />
                    <Row label={fieldLabel(mrz.issuing_country === 'ESP' && mrz.document_code.startsWith('I') ? 'supportNumber' : 'documentNumber')} value={mrz.document_number} />
                    {mrz.personal_number ? <Row label={fieldLabel('personalNumber')} value={mrz.personal_number} /> : null}
                    <Row label={fieldLabel('expiryDate')} value={shortDate(mrz.expiry_date)} />
                    <Row label={fieldLabel('issuingState')} value={country ? translate(country) : mrz.issuing_country} />
                </>}
                <Text style={styles.docTitle}>{translate(`IdentityFlow.docTitle.${documentType}`)}</Text>
                <Picture uri={result.front.photo.uri} label={translate('IdentityFlow.results.images.front')} wide />
            </>}
            {tab === 'text' && (fields.length ? fields.map(field => <Row key={field.key} label={fieldLabel(field.key)}
                value={field.key === 'sex' ? translate(`IdentityFlow.results.sex.${field.value}`) : field.key === 'issuingState' && countryKey(field.value) ? translate(countryKey(field.value)!) : field.value}
                state={field.state} valueOk={field.state === 'ok'} />) : <Text style={styles.note}>{translate('IdentityFlow.results.noMrz')}</Text>)}
            {tab === 'images' && <>
                <Picture uri={result.portrait?.uri} label={translate('IdentityFlow.results.images.portrait')} />
                <Picture uri={result.signature?.uri} label={translate('IdentityFlow.results.images.signature')} wide />
                <Picture uri={result.front.photo.uri} label={translate('IdentityFlow.results.images.front')} wide />
                <Picture uri={result.back?.photo.uri} label={translate('IdentityFlow.results.images.back')} wide />
                <Picture uri={result.selfie.photo.uri} label={translate('IdentityFlow.results.images.selfie')} />
            </>}
            {tab === 'security' && <>
                <Row label={translate('IdentityFlow.results.security.holograms')} state={checks.holograms} />
                <Row label={translate('IdentityFlow.results.security.photoMatch')} state={checks.photoMatch} />
            </>}
            {tab === 'checks' && <>
                <Section title={translate('IdentityFlow.results.checks.biometric')} />
                <Row label={translate('IdentityFlow.results.checks.faceMatch')} state={checks.faceMatch} />
                <Row label={translate('IdentityFlow.results.checks.liveness')} state={checks.liveness} />
                <Section title={translate('IdentityFlow.results.checks.document')} />
                <Text style={styles.subsection}>{translate('IdentityFlow.results.checks.optical')}</Text>
                <Row label={translate('IdentityFlow.results.checks.documentType')} state={checks.documentType} />
                <Row label={translate('IdentityFlow.results.checks.textFields')} state={checks.textFields} />
                <Row label={translate('IdentityFlow.results.checks.imageQuality')} state={checks.imageQuality} />
                <Row label={translate('IdentityFlow.results.checks.authenticity')} state={checks.authenticity} />
                <Text style={styles.subsection}>{translate('IdentityFlow.results.checks.rfid')}</Text>
                {(['bac', 'pace', 'ca', 'ta', 'aa', 'pa'] as const).map(key => <Row key={key} label={translate(`IdentityFlow.results.checks.${key}`)} state='unchecked' />)}
            </>}
            {tab !== 'general' && tab !== 'images' && <Text style={styles.legend}>{translate('IdentityFlow.results.legend')}</Text>}
            {footer}
        </ScrollView>
    </View>;
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: BG },
    top: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 16, paddingTop: 44, paddingBottom: 12 },
    topTitle: { color: TEXT, fontSize: 21 },
    header: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
    name: { color: TEXT, fontSize: 19, fontWeight: '700' },
    subtitle: { color: MUTED, fontSize: 14, marginTop: 2 },
    statusRow: { flexDirection: 'row', gap: 14, marginTop: 10 },
    statusIcon: { width: 28, height: 28 },
    badge: { position: 'absolute', right: -1, bottom: -1, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: BG },
    portrait: { width: 68, height: 86, borderRadius: 4 },
    tabs: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#3A3B42' },
    tab: { paddingHorizontal: 10, paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabActive: { borderBottomColor: SMAYTA_ORANGE },
    tabText: { color: MUTED, fontSize: 12.5, fontWeight: '600' },
    body: { padding: 16, paddingBottom: 40 },
    row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#34353C', gap: 10 },
    rowLabel: { color: MUTED, fontSize: 14, flex: 1 },
    rowValue: { color: TEXT, fontSize: 14, flex: 1.2 },
    rowMark: { width: 24, alignItems: 'flex-end' },
    dash: { color: MUTED },
    section: { color: TEXT, fontSize: 17, fontWeight: '700', marginTop: 18, marginBottom: 4 },
    subsection: { color: MUTED, fontSize: 15, marginTop: 12 },
    docTitle: { color: TEXT, fontSize: 15, fontWeight: '700', textAlign: 'center', marginTop: 22, marginBottom: 10 },
    picture: { alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#34353C' },
    pictureWide: { width: '100%', aspectRatio: 1.59, borderRadius: 8 },
    pictureTall: { width: 150, height: 190, borderRadius: 6 },
    pictureLabel: { color: TEXT, fontSize: 13, marginTop: 8 },
    note: { color: MUTED, fontSize: 14, marginVertical: 12 },
    legend: { color: MUTED, fontSize: 12, marginTop: 18 },
});
