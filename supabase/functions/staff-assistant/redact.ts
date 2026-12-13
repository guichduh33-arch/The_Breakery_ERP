// ADR-071 — nettoyage du texte libre, aux deux frontières de l'EF.
// - Entrée : la question est conservée et relue par le super admin. Un PIN, un mot
//   de passe ou un jeton tapé par erreur y serait stocké en clair : il est masqué
//   AVANT l'enregistrement et avant l'envoi au modèle.
// - Sortie : la réponse du modèle passe par le même masque.
// Le masque reste étroit : masquer toute suite de chiffres détruirait les montants
// (150000) et les numéros de document dont l'employé parle.

export const HIDDEN = '[hidden]';

const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g,
  /\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b[0-9a-f]{32,}\b/gi,
];

// « PIN 123456 », « pin saya: 1234 » : les chiffres qui suivent le mot PIN.
const PIN_PATTERN = /\b(pin)\b([^\d\n]{0,15})\d{4,8}\b/gi;
// « password: abc », « kata sandi = abc » : seulement avec un séparateur explicite,
// pour ne pas masquer « password reset is not working ».
const PASSWORD_PATTERN = /\b(password|passcode|kata ?sandi|sandi)(\s*[:=]\s*)\S+/gi;

export function maskSecrets(text: string): string {
  let clean = text;
  for (const pattern of SECRET_PATTERNS) clean = clean.replace(pattern, HIDDEN);
  clean = clean.replace(PIN_PATTERN, `$1$2${HIDDEN}`);
  return clean.replace(PASSWORD_PATTERN, `$1$2${HIDDEN}`);
}

function isControl(code: number): boolean {
  return code < 0x20 || code === 0x7f;
}

/**
 * Retire les caractères de contrôle (NUL compris : Postgres le refuse dans un
 * `text`). Texte sur une ligne : chaque contrôle devient une espace. Texte sur
 * plusieurs lignes : retours à la ligne et tabulations gardés, CRLF normalisé,
 * les autres contrôles retirés.
 */
export function stripControls(text: string, multiline: boolean): string {
  const source = multiline ? text.replace(/\r\n?/g, '\n') : text;
  let out = '';
  for (const ch of source) {
    const code = ch.charCodeAt(0);
    if (!isControl(code)) out += ch;
    else if (multiline && (ch === '\n' || ch === '\t')) out += ch;
    else if (!multiline) out += ' ';
  }
  return out;
}
