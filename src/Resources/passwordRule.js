// The same password rule the server applies (wageserver
// SystemModule/passwordPolicy.js), so forms can say what is wrong before
// sending. The server still decides; keep the two in step.
export const MIN_PASSWORD_LENGTH = 10

const COMMON = new Set([
  'password1', 'password12', 'password123', 'password1234', 'passw0rd123', 'qwerty1234', 'qwertyuiop1',
  'abc1234567', 'abcd123456', '1q2w3e4r5t', '1qaz2wsx3edc', 'iloveyou12', 'welcome123', 'welcome1234',
  'admin12345', 'administrator1', 'letmein123', 'football12', 'monkey1234', 'dragon1234', 'sunshine12',
  'princess12', 'trustno1234', 'baseball12', 'superman12', 'starwars12', 'changeme123', 'default123',
  'nigeria123', 'nigeria1234', 'lagos12345', 'abuja12345', 'jesus12345', 'god1234567', 'blessing12',
  'enterprise1', 'enterprise123', 'compute123', 'epxcentral1', 'company123', 'business123', 'test123456',
  'user123456', 'login12345', 'pass123456', 'secret1234', 'master1234', 'hello12345', 'computer12',
])

const squash = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** '' when the password is acceptable, otherwise the reason. */
export const passwordProblem = (password, { email = '', name = '', company = '' } = {}) => {
  const value = String(password || '')
  if (value.trim() !== value) return 'The password cannot start or end with a space.'
  if (value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return 'Use both letters and numbers.'
  const plain = squash(value)
  if (COMMON.has(plain) || /^(\d)\1+$/.test(plain) || /^(0123456789|1234567890|9876543210)/.test(plain)) {
    return 'That password is too common. Choose something less predictable.'
  }
  const local = squash(String(email).split('@')[0])
  for (const part of [local, squash(email), squash(name), squash(company)]) {
    if (part.length >= 4 && plain.includes(part)) return 'The password cannot contain your email, name or company name.'
  }
  return ''
}

export const PASSWORD_HINT = `At least ${MIN_PASSWORD_LENGTH} characters, with letters and numbers, not your name or email.`
