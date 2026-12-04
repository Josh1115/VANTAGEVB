import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

// Sync is manual (AUTO_SYNC_ENABLED is off), so after a sync that changed
// something, spell out what to do on the coach's other devices.
export function SyncDoneModal({ onClose }) {
  return (
    <Modal
      title="✅ Synced! This device is saved to the cloud."
      onClose={onClose}
      footer={<Button onClick={onClose}>Got it</Button>}
    >
      <p className="text-slate-300 mb-3">To see these changes on your other iPad or computer:</p>
      <ol className="list-decimal pl-5 space-y-2 text-slate-200">
        <li>Open Vantage on the other device.</li>
        <li>Tap <strong>Sync Now</strong> (Home page or Settings).</li>
        <li>Wait for the "Synced" message. Your matches will appear.</li>
      </ol>
      <p className="text-sm text-amber-400 mt-4 mb-2">
        Tip: Always tap Sync Now on a device <strong>before</strong> you start using it.
      </p>
    </Modal>
  );
}
