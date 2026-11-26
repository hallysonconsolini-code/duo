import './remote.css'

/**
 * Impressão digital SHA-256 em quatro linhas de oito pares. O anfitrião e o cliente usam o mesmo
 * desenho, para a conferência ser linha a linha.
 */
export function Fingerprint({ value }: { value: string }) {
  const pairs = value.split(':')
  const lines: string[] = []
  for (let i = 0; i < pairs.length; i += 8) lines.push(pairs.slice(i, i + 8).join(':'))
  return (
    <code className="remote-fingerprint" aria-label={`Impressão digital ${value}`}>
      {lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </code>
  )
}
