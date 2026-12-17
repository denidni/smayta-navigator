const weights = [7, 3, 1];
const spanishLetters = 'TRWAGMYFPDXBNJZSQVHLCKE';
const niePrefixes: Record<string, string> = { X: '0', Y: '1', Z: '2' };

function hasSpanishIdentityNumber(text: string): boolean {
    const candidates = text.matchAll(/\b([XYZ]?[ .-]*\d(?:[ .-]*\d){6,7})[ .-]*([A-Z])\b/g);
    for (const [, rawNumber, letter] of candidates) {
        const number = rawNumber.replace(/[ .-]/g, '');
        if (number.length !== 8) continue;
        const decimal = niePrefixes[number[0]] ? niePrefixes[number[0]] + number.slice(1) : number;
        if (spanishLetters[Number(decimal) % spanishLetters.length] === letter) return true;
    }
    return false;
}

function check(value: string, digit: string): boolean {
    const sum = Array.from(value).reduce((total, character, index) => {
        const code = character.charCodeAt(0);
        const number = character === '<' ? 0 : code <= 57 ? code - 48 : code - 55;
        return total + number * weights[index % weights.length];
    }, 0);
    return /^\d$/.test(digit) && sum % 10 === Number(digit);
}

function dateRead(value: string, digit: string): boolean {
    return /^\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(value) && check(value, digit);
}

export function isDocumentPreviewReadable(text: string, side: 'front' | 'back', passport: boolean): boolean {
    const lines = text.toUpperCase().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!passport && side === 'front') {
        const visible = lines.join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const spanishCard = /DOCUMENTO NACIONAL|IDENTIDAD|RESIDENCIA|EXTRANJERO|RESIDENCE PERMIT|TITRE DE SEJOUR/.test(visible) &&
            hasSpanishIdentityNumber(visible);
        const algerianCard = (/بطاقة|الجزائر|IDENTITE|ALGERIE/.test(visible) || /\b\d{18}\b/.test(visible)) &&
            /\b\d{9}\b/.test(visible) && /\b\d{4}[.\/-]\d{2}[.\/-]\d{2}\b/.test(visible);
        return spanishCard || algerianCard;
    }

    const compact = lines.map(line => line.replace(/\s/g, '').replace(/[‹«]/g, '<'));
    return compact.some((first, index) => {
        const second = compact[index + 1] ?? '';
        if (passport) {
            return /^P[A-Z<][A-Z]{3}[A-Z<]{39}$/.test(first) && first.slice(5).includes('<<') &&
                /^[A-Z0-9<]{44}$/.test(second) && check(second.slice(0, 9), second[9]) &&
                dateRead(second.slice(13, 19), second[19]) && dateRead(second.slice(21, 27), second[27]) &&
                check(second.slice(0, 10) + second.slice(13, 20) + second.slice(21, 43), second[43]);
        }
        const names = compact[index + 2] ?? '';
        return /^[IAC][A-Z<][A-Z]{3}[A-Z0-9<]{25}$/.test(first) && /^[A-Z0-9<]{30}$/.test(second) &&
            /^[A-Z<]{30}$/.test(names) && names.includes('<<') && check(first.slice(5, 14), first[14]) &&
            dateRead(second.slice(0, 6), second[6]) && dateRead(second.slice(8, 14), second[14]) &&
            check(first.slice(5) + second.slice(0, 7) + second.slice(8, 15) + second.slice(18, 29), second[29]);
    });
}
