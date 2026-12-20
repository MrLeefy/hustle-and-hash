import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

const Apartment = lazy(() => import('../../home/Apartment'));

export const OpenHome = createContext<() => void>(() => {});

export function useHomeAccess() {
  const [visiting, setVisiting] = useState(false);

  useEffect(() => {
    if (!visiting) return;
    const leave = () => setVisiting(false);
    window.addEventListener('popstate', leave);
    return () => window.removeEventListener('popstate', leave);
  }, [visiting]);

  function enter() {
    // A phone's Back gesture should return to the same screen, including a paused shift.
    history.pushState({ pipHome: true }, '');
    setVisiting(true);
  }

  function leave() {
    if (history.state?.pipHome) history.back();
    else setVisiting(false);
  }

  return { visiting, enter, leave };
}

export function HomeButton() {
  const open = useContext(OpenHome);
  return (
    <button
      type="button"
      className="btn-enamel btn-cherry btn-sm home-button"
      data-testid="btn-home"
      aria-haspopup="dialog"
      onClick={open}
    >
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path fill="#fff6ce" d="M5 15 16 6l11 9v12q0 2-2 2H7q-2 0-2-2z" />
        <path fill="#ffbd32" d="M23 6V3h4v8L31 15l-2 3L16 7 3 18l-2-3L16 2z" />
        <path fill="#9b263d" d="M12 28v-7a4 4 0 0 1 8 0v7z" />
      </svg>
      Home
    </button>
  );
}

export function HomeDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      className="home-dialog"
      ref={ref}
      aria-label="Pip’s Place"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <Suspense
        fallback={
          <button className="btn-enamel btn-teal" onClick={onClose}>
            Back
          </button>
        }
      >
        <Apartment onClose={onClose} />
      </Suspense>
    </dialog>
  );
}
