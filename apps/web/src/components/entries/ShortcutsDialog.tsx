import { Dialog } from '../ui';

const shortcuts: [string[], string][] = [
  [['j'], 'Nächster Eintrag'],
  [['k'], 'Vorheriger Eintrag'],
  [['Enter', 'o'], 'Popup öffnen'],
  [['Esc'], 'Popup schließen'],
  [['←', '→'], 'Im Popup zurück / vor'],
  [['v'], 'Extern lesen (im Popup)'],
  [['u'], 'Als ungelesen markieren (im Popup)'],
  [['s'], 'Später lesen umschalten'],
  [['g'], 'Gruppierung umschalten'],
  [['l'], 'Liste / Kacheln umschalten'],
  [['r'], 'Übersicht aktualisieren'],
  [['/'], 'Suche'],
  [['?'], 'Diese Übersicht'],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Tastaturkürzel">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
          {shortcuts.map(([keys, label]) => (
            <tr key={label}>
              <td className="py-2 pr-4 whitespace-nowrap">
                {keys.map((k, i) => (
                  <span key={k}>
                    {i > 0 && <span className="mx-1 text-stone-400">oder</span>}
                    <kbd className="rounded-md border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-xs dark:border-stone-700 dark:bg-stone-800">
                      {k}
                    </kbd>
                  </span>
                ))}
              </td>
              <td className="py-2 text-stone-700 dark:text-stone-300">{label}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}
