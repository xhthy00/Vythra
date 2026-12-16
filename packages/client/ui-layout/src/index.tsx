import type { ReactNode } from 'react'
import { PanelLeft, PanelRight } from 'lucide-react'
import css from './style.module.css'

type Props = {
  sidebar: ReactNode
  children: ReactNode
  rightbar: ReactNode
  engine: string
  title: string
  left: boolean
  right: boolean
  toggleLeft(): void
  toggleRight(): void
}
export function AppFrame(p: Props) {
  return (
    <div className={css.frame}>
      {p.left && <aside>{p.sidebar}</aside>}
      <main>
        <header>
          <button title="切换侧栏" onClick={p.toggleLeft}>
            <PanelLeft size={17} />
          </button>
          <span>{p.title}</span>
          <small>{p.engine}</small>
          <button title="切换任务详情" onClick={p.toggleRight}>
            <PanelRight size={17} />
          </button>
        </header>
        {p.children}
      </main>
      {p.right && <section>{p.rightbar}</section>}
    </div>
  )
}
