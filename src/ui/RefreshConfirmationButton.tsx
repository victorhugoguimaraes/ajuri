import { Icon } from './Icon'

export function RefreshConfirmationButton({ refreshing, disabled, onClick }: {
  refreshing: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return <button type="button" className="vault-icon-button" title="Atualizar confirmação" aria-label="Atualizar confirmação"
    aria-busy={refreshing} disabled={disabled || refreshing} onClick={onClick}>
    <Icon name="refresh" />
  </button>
}
