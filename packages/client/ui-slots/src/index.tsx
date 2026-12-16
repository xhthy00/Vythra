import { Component, type ReactNode } from 'react'

export type Slot = 'sidebar' | 'main' | 'rightbar'
export class Slots {
  private views = new Map<Slot, () => ReactNode>()
  register(name: Slot, render: () => ReactNode) {
    if (this.views.has(name)) throw Error('Duplicate slot: ' + name)
    this.views.set(name, render)
    return () => {
      if (this.views.get(name) === render) this.views.delete(name)
    }
  }
  render(name: Slot) {
    const View = this.views.get(name)
    return (
      View && (
        <Boundary key={name}>
          <View />
        </Boundary>
      )
    )
  }
}
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <p role="alert">此区域加载失败</p> : this.props.children
  }
}
