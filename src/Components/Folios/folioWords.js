// Who an open account is for, by industry. A shop has no patients and a clinic
// has no table tabs, so each is offered its own kinds and its own word for the
// number the till searches by. A workspace without an industry is offered every
// kind, as before. A folio already opened under another kind keeps it, and the
// server takes the same kinds from everyone.
const PLAIN = { kinds: ['company', 'other'], people: 'companies and regular customers', ref: 'Account number', find: 'name' }
const BY_INDUSTRY = {
    hospitality: { kinds: ['guest', 'tab', 'company', 'other'], people: 'guests, table tabs and companies', ref: 'Room or table number', find: 'name, room' },
    restaurants: { kinds: ['tab', 'guest', 'company', 'other'], people: 'table tabs, guests and companies', ref: 'Table number', find: 'name, table' },
    healthcare: { kinds: ['patient', 'company', 'other'], people: 'patients and companies', ref: 'Patient number', find: 'name, patient number' },
    education: { kinds: ['student', 'company', 'other'], people: 'students and companies', ref: 'Student number', find: 'name, student number' },
}
const EVERYONE = { kinds: null, people: 'guests, patients, students, table tabs and companies', ref: 'Room, patient or table number', find: 'name, room' }

export const folioWordsFor = (centralCompany) => {
    const industry = centralCompany?.industryGuide?.industry || centralCompany?.industry
    if (!industry || industry === 'general') return EVERYONE
    return BY_INDUSTRY[industry] || PLAIN
}
