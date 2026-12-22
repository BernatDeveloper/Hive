import { passwordStrength } from './password-strength'

// Estilos en auth.css (los carga App).
export default function PasswordStrength({ password }: { password: string }) {
  if (!password) return null
  const strength = passwordStrength(password)
  return (
    <div className={`pw-strength pw-strength--${strength.level}`}>
      <div className="pw-strength-bar">
        <span style={{ width: `${(strength.score / 5) * 100}%` }} />
      </div>
      <span className="pw-strength-label">Seguridad: {strength.level}</span>
    </div>
  )
}
