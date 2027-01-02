import { useEffect, useRef, useState } from 'react'
import type { About } from '../../../shared/types'

const Link = ({ to, children }: { to: string; children: string }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
)

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [about, setAbout] = useState<About | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
    void window.api.about().then(setAbout)
  }, [])

  return (
    <dialog ref={dialog} className="about" onClose={onClose}>
      <header>
        <h2>About BrickSlicer</h2>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <p>
        {about && `Version ${about.version}. `}Turns a Rebrickable parts list into printable bricks.
      </p>
      <p>
        Free and open source. If you like it, you can <Link to="https://ko-fi.com/shanedolin">support it on Ko-fi</Link>.
      </p>

      <h3>Part models</h3>
      <p>
        From the <Link to="https://www.ldraw.org/">LDraw</Link> parts library, licensed{' '}
        <Link to="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Link>. BrickSlicer rebuilds
        them into printable solids and resizes studs, tubes and walls to fit.
      </p>
      {about?.ldrawAgreement && (
        <details>
          <summary>The LDraw library agreement</summary>
          <pre>{about.ldrawAgreement}</pre>
        </details>
      )}

      <h3>Part names, colors and pictures</h3>
      <p>
        From <Link to="https://rebrickable.com/downloads/">Rebrickable</Link>.
      </p>

      <h3>Printers and filaments</h3>
      <p>
        Bambu's printer presets and filament colors are read from your own install of Bambu Studio.
        None of it comes with this app.
      </p>
      <p>
        Overture, SUNLU and eSUN colors are from{' '}
        <Link to="https://github.com/Donkie/SpoolmanDB">SpoolmanDB</Link>.
      </p>
      {about?.filamentLicense && (
        <details>
          <summary>SpoolmanDB license</summary>
          <pre>{about.filamentLicense}</pre>
        </details>
      )}

      <h3>Built with</h3>
      <p>
        Electron, React, three.js, React Three Fiber, Manifold, fflate, node-stream-zip and Papa
        Parse.
      </p>

      <p className="muted small">
        LEGO is a trademark of the LEGO Group, which doesn't sponsor or endorse this app. Not
        affiliated with Bambu Lab, Rebrickable or LDraw.org.
      </p>
    </dialog>
  )
}
