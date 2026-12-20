// Type boundary for the separately loaded PeerJS browser bundle.
// Directory replies and encrypted packets use the same event, so callers
// must validate each received value before passing it on to the session.
export interface PeerLink {
  readonly peer: string
  readonly open: boolean
  readonly peerConnection: RTCPeerConnection
  readonly dataChannel: RTCDataChannel
  on(event: 'open' | 'close', listener: () => void): this
  on(event: 'error', listener: (error: Error) => void): this
  on(event: 'data', listener: (data: unknown) => void): this
  send(data: string | Uint8Array): void
  close(): void
}

export interface PeerNode {
  readonly open: boolean
  readonly disconnected: boolean
  readonly destroyed: boolean
  on(event: 'open' | 'disconnected', listener: (id: string) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  on(event: 'connection', listener: (link: PeerLink) => void): this
  connect(id: string, options: { reliable: boolean }): PeerLink
  reconnect(): void
  destroy(): void
}

declare global {
  var Peer: new (id: string, options: {
    secure: boolean
    host?: string
    port?: number
    path?: string
    config?: RTCConfiguration
  }) => PeerNode
}
