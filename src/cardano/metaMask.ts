import type { TestNetwork } from '../domain/api'
import type { PublicCoreSdk } from '@nufi/dapp-client-core'

const metaMaskOrigin: Record<TestNetwork, string> = {
  preview: 'https://wallet-preview-staging.nu.fi',
  preprod: 'https://wallet-testnet-staging.nu.fi',
}
let initialization: Promise<void> | undefined
let activeNetwork: TestNetwork | undefined
let core: PublicCoreSdk | undefined

// Load the third-party widget only after the person chooses MetaMask.
export function prepareMetaMask(network: TestNetwork) {
  if (activeNetwork && activeNetwork !== network) {
    return Promise.reject(new Error('A rede do Ajuri mudou. Recarregue a página antes de conectar a MetaMask.'))
  }
  if (!initialization) {
    activeNetwork = network
    initialization = Promise.all([import('@nufi/dapp-client-core'), import('@nufi/dapp-client-cardano')])
      .then(async ([{ default: sdk }, { initNufiDappCardanoSdk }]) => {
        sdk.init(metaMaskOrigin[network], { colorMode: 'light', zIndex: 1000 })
        initNufiDappCardanoSdk(sdk, 'snap')
        core = sdk
      }).catch(error => {
        initialization = undefined
        activeNetwork = undefined
        throw error
      })
  }
  return initialization.then(async () => {
    const widget = await core!.getWidgetApi()
    widget.showWidget('opened')
  })
}

export function hideMetaMaskWidget() {
  if (core) void core.getWidgetApi().then(widget => widget.hideWidget()).catch(() => {})
}
