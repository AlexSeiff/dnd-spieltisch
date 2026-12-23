import { useState } from "react";
import { Copy, LogOut, RefreshCw, Trash2, Users, X } from "lucide-react";
import type { Session } from "../session";
import { Avatar, Modal } from "./ui";
import {
  forgetSeat,
  inviteLink,
  knownSeats,
  leaveSeat,
  openTable,
  takeSeat,
} from "../online/seats";
import type { Seat } from "../online/seats";

/** Opens a table with the local campaign or returns to one of the last tables. */
export function OpenTableDialog({
  session,
  onClose,
}: {
  session: Session;
  onClose: () => void;
}) {
  const [hostKey, setHostKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [seats, setSeats] = useState(knownSeats);
  return (
    <Modal title="Online spielen" onClose={onClose}>
      {seats.length > 0 && (
        <section className="online-section">
          <h3>Eure Tische</h3>
          {seats.map((seat) => (
            <div className="online-row" key={seat.token}>
              <span>
                <strong>{seat.name}</strong>
                <small>{seat.role === "gm" ? "Spielleiter" : "Spieler"}</small>
              </span>
              <button
                className="button subtle small-button"
                onClick={() => takeSeat(seat)}
              >
                Fortsetzen
              </button>
              <button
                className="icon-button"
                aria-label={seat.name + " aus der Liste entfernen"}
                onClick={() => {
                  forgetSeat(seat.token);
                  setSeats(knownSeats());
                }}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </section>
      )}
      {session.actor.role === "gm" ? (
        <form
          className="online-section"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              takeSeat(await openTable(session.state, hostKey));
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          <h3>Neuen Tisch eröffnen</h3>
          <p>
            Der Tisch startet mit einer Kopie von „{session.state.campaign.name}
            “. Danach bekommst du für jeden Helden einen Einladungslink.
          </p>
          <label className="field">
            Eröffnungscode
            <input
              type="password"
              autoComplete="off"
              required
              value={hostKey}
              onChange={(e) => setHostKey(e.target.value)}
            />
          </label>
          {error && (
            <p className="online-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button className="button primary" type="submit" disabled={busy}>
              <Users size={16} />
              {busy ? "Wird eröffnet …" : "Tisch eröffnen"}
            </button>
          </div>
        </form>
      ) : (
        <p>Als Spieler öffnest du den Einladungslink deines Spielleiters.</p>
      )}
    </Modal>
  );
}

/** Who is at the table. The GM also hands out and renews invitations here. */
export function TableDialog({
  session,
  seat,
  onClose,
  notify,
  exportCampaign,
}: {
  session: Session;
  seat: Seat;
  onClose: () => void;
  notify: (message: string) => void;
  exportCampaign: () => Promise<boolean>;
}) {
  const online = session.online!;
  const gm = session.actor.role === "gm";
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState("");
  const [confirm, setConfirm] = useState<
    { type: "renew"; id: string; name: string } | { type: "delete" } | null
  >(null);
  async function copy(token: string) {
    const text = inviteLink({ tableId: online.tableId, token });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(token);
    } catch {
      setLink(text);
    }
  }
  const people = [
    { id: "gm", name: "Spielleiter", color: undefined },
    ...session.state.characters,
  ];
  if (confirm)
    return (
      <Modal
        title={confirm.type === "delete" ? "Tisch auflösen" : "Link erneuern"}
        onClose={() => setConfirm(null)}
      >
        <p>
          {confirm.type === "delete"
            ? "Der Tisch wird für alle gelöscht. Der Spielstand wird vorher als Datei heruntergeladen."
            : "Der bisherige Link von " +
              confirm.name +
              " funktioniert danach nicht mehr."}
        </p>
        <div className="modal-actions">
          <button className="button ghost" onClick={() => setConfirm(null)}>
            Abbrechen
          </button>
          <button
            className="button danger"
            onClick={async () => {
              if (confirm.type === "delete" && !(await exportCampaign()))
                return;
              const reply = await (confirm.type === "delete"
                ? online.deleteTable()
                : online.renewInvite(confirm.id));
              if (!reply.ok) notify(reply.error);
              else if (confirm.type === "renew") notify("Link erneuert.");
              setConfirm(null);
            }}
          >
            {confirm.type === "delete" ? "Tisch auflösen" : "Link erneuern"}
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title="Eure Runde" onClose={onClose}>
      <section className="online-section">
        {people.map((p) => {
          const here = online.present.includes(p.id),
            token = p.id === "gm" ? seat.token : online.invites[p.id];
          return (
            <div className="online-row" key={p.id}>
              <Avatar name={p.name} color={p.color} small />
              <span>
                <strong>{p.name}</strong>
                <small className={here ? "is-present" : ""}>
                  {here ? "Am Tisch" : "Nicht verbunden"}
                </small>
              </span>
              {gm && token && (
                <button
                  className="button subtle small-button"
                  aria-label={"Link für " + p.name + " kopieren"}
                  onClick={() => copy(token)}
                >
                  <Copy size={14} />
                  {copied === token
                    ? "Kopiert"
                    : p.id === "gm"
                      ? "SL-Link"
                      : "Link"}
                </button>
              )}
              {gm && p.id !== "gm" && (
                <button
                  className="icon-button"
                  title="Link erneuern"
                  aria-label={"Link für " + p.name + " erneuern"}
                  onClick={() =>
                    setConfirm({ type: "renew", id: p.id, name: p.name })
                  }
                >
                  <RefreshCw size={15} />
                </button>
              )}
            </div>
          );
        })}
        {gm && (
          <p className="muted">
            Wer einen Link hat, spielt damit diesen Helden. Der SL-Link öffnet
            deine Ansicht auf einem anderen Gerät: nicht weitergeben.
          </p>
        )}
        {link && (
          <label className="field">
            Link zum Kopieren
            <input
              readOnly
              autoFocus
              value={link}
              onFocus={(e) => e.target.select()}
            />
          </label>
        )}
      </section>
      <div className="modal-actions">
        {gm && (
          <button
            className="button danger"
            onClick={() => setConfirm({ type: "delete" })}
          >
            <Trash2 size={15} />
            Tisch auflösen
          </button>
        )}
        <button className="button ghost" onClick={leaveSeat}>
          <LogOut size={15} />
          Tisch verlassen
        </button>
      </div>
    </Modal>
  );
}
