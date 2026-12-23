import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Users,
  Dices,
  Backpack,
  Swords,
  Map,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  Upload,
  Undo2,
  Check,
  AlertCircle,
  X,
  Laptop,
  ShieldCheck,
  ArrowUpRight,
} from "lucide-react";
import type { CampaignState, DiceResult, Role, View } from "./domain/types";
import type { GameAction } from "./domain/actions";
import { parseCampaign, MAX_IMPORT_SIZE } from "./domain/validate";
import { useLocalTable } from "./hooks/useLocalTable";
import { useOnlineTable } from "./hooks/useOnlineTable";
import { usePrefs } from "./hooks/usePrefs";
import type { Prefs } from "./hooks/usePrefs";
import type { Session } from "./session";
import {
  ONLINE,
  currentSeat,
  forgetSeat,
  leaveSeat,
  rememberSeat,
  withPictures,
} from "./online/seats";
import type { Seat } from "./online/seats";
import { OpenTableDialog, TableDialog } from "./components/OnlineDialog";
import { D20, Modal } from "./components/ui";
import { DiceTray, ROLL_DURATION } from "./components/DiceTray";
import { Journal } from "./views/Journal";
import { Atlas } from "./views/Atlas";
import { Overview } from "./views/Overview";
import { Characters } from "./views/Characters";
import { DiceRoom } from "./views/DiceRoom";
import type { Roll } from "./views/DiceRoom";
import { Inventory } from "./views/Inventory";
import { CombatView } from "./views/Combat";

const navigation = [
  { id: "overview" as View, label: "Übersicht", icon: LayoutDashboard },
  { id: "characters" as View, label: "Charaktere", icon: Users },
  { id: "dice" as View, label: "Würfelraum", icon: Dices },
  { id: "inventory" as View, label: "Inventar", icon: Backpack },
  { id: "combat" as View, label: "Kampf", icon: Swords },
  { id: "map" as View, label: "Karten", icon: Map },
];
const initialSeat = currentSeat();
// Another invitation opened in the same tab.
window.addEventListener("hashchange", () => {
  if (ONLINE && location.hash.startsWith("#tisch=")) location.reload();
});

export default function App() {
  return initialSeat ? <OnlineTable seat={initialSeat} /> : <LocalTable />;
}
function LocalTable() {
  const [prefs, setPrefs] = usePrefs();
  const session = useLocalTable(prefs, setPrefs);
  return <TableScreen session={session} prefs={prefs} setPrefs={setPrefs} />;
}
function OnlineTable({ seat }: { seat: Seat }) {
  const [prefs, setPrefs] = usePrefs();
  const { status, session } = useOnlineTable(seat);
  const name = session?.state.campaign.name,
    role = session?.actor.role;
  useEffect(() => {
    if (name !== undefined && role) rememberSeat({ ...seat, name, role });
  }, [seat, name, role]);
  const ended = status === "invalid" || status === "deleted";
  useEffect(() => {
    if (ended) forgetSeat(seat.token);
  }, [seat, ended]);
  if (session && !ended)
    return (
      <TableScreen
        session={session}
        seat={seat}
        prefs={prefs}
        setPrefs={setPrefs}
      />
    );
  return (
    <main className="online-wait" role="status">
      <D20 size={64} />
      <h1>
        {status === "deleted"
          ? "Dieser Tisch wurde aufgelöst"
          : status === "invalid"
            ? "Dieser Link gilt nicht mehr"
            : "Du nimmst am Tisch Platz …"}
      </h1>
      {status === "invalid" && (
        <p>Bitte deinen Spielleiter um einen neuen Einladungslink.</p>
      )}
      {status === "lost" && <p>Der Tisch antwortet nicht. Neuer Versuch …</p>}
      <button className="button subtle" onClick={leaveSeat}>
        Zum lokalen Spieltisch
      </button>
    </main>
  );
}

function TableScreen({
  session,
  seat,
  prefs,
  setPrefs,
}: {
  session: Session;
  seat?: Seat;
  prefs: Prefs;
  setPrefs: (changes: Partial<Prefs>) => void;
}) {
  const { actor, canUndo, local, online } = session;
  const { role } = actor;
  const ownId = local ? local.ownId : actor.characterId || "";
  const [dialogOpen, setDialogOpen] = useState(false);
  const [view, setView] = useState<View>("overview");
  const [selectedId, setSelectedId] = useState(
    ownId || session.state.characters[0]?.id || "",
  );
  const [notice, setNotice] = useState("");
  const [pendingRoll, setPendingRoll] = useState<DiceResult | null>(null);
  const rollTimer = useRef<number | null>(null);
  const roleRef = useRef(role);
  roleRef.current = role;
  const visiblePending =
    pendingRoll && (role === "gm" || !pendingRoll.secret) ? pendingRoll : null;
  useEffect(
    () => () => {
      if (rollTimer.current !== null) window.clearTimeout(rollTimer.current);
    },
    [],
  );
  const [importPreview, setImportPreview] = useState<CampaignState | null>(
    null,
  );
  // A rolled result belongs to the table at once; it stays hidden until the dice have landed.
  const state = pendingRoll
    ? {
        ...session.state,
        rolls: session.state.rolls.filter((r) => r.id !== pendingRoll.id),
      }
    : session.state;
  const importRef = useRef<HTMLInputElement>(null);
  const activeLabel =
    navigation.find((n) => n.id === view)?.label || "Sitzungsnotizen";
  useEffect(() => {
    if (notice) {
      const timer = window.setTimeout(() => setNotice(""), 6500);
      return () => window.clearTimeout(timer);
    }
  }, [notice]);
  // Everybody hears about the rolls of the others.
  const newest = session.state.rolls[0];
  const seenRoll = useRef(newest?.id);
  useEffect(() => {
    if (!newest || newest.id === seenRoll.current) return;
    seenRoll.current = newest.id;
    if (Date.now() - Date.parse(newest.time) > 30_000) return;
    const name = newest.by?.name || "Jemand",
      // Rolls from the sheet already start with the hero's name.
      what = newest.label.replace(name + " · ", "") || newest.formula;
    setNotice(name + " würfelt " + newest.total + " (" + what + ").");
  }, [newest]);
  const rolling = useRef(false);
  const roll: Roll = async (
    formula,
    label = "",
    mode = "normal",
    secret = false,
  ) => {
    if (rolling.current) return;
    rolling.current = true;
    const reply = await session.perform({
      type: "dice.roll",
      formula,
      label,
      mode,
      secret: role === "gm" && secret,
    });
    if (!reply.ok || !reply.roll) {
      rolling.current = false;
      if (!reply.ok) setNotice(reply.error);
      return;
    }
    const result = reply.roll;
    seenRoll.current = result.id;
    setNotice("");
    setPendingRoll(result);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 120
      : ROLL_DURATION;
    rollTimer.current = window.setTimeout(() => {
      setPendingRoll(null);
      rollTimer.current = null;
      rolling.current = false;
      if (!result.secret || roleRef.current === "gm")
        setNotice(
          (label ? label + ": " : "") +
            result.total +
            " gewürfelt (" +
            result.formula +
            ").",
        );
    }, duration);
  };
  async function act(action: GameAction) {
    const reply = await session.perform(action);
    if (!reply.ok) setNotice(reply.error);
    return reply.ok;
  }
  function download(content: string, name: string) {
    const url = URL.createObjectURL(
      new Blob([content], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      name + "-" + new Date().toISOString().slice(0, 10) + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportCampaign() {
    try {
      const full = await withPictures(session.state);
      download(JSON.stringify(full, null, 2), "wuerfelwerk");
      setNotice("Spielstand als JSON exportiert.");
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    }
  }
  async function importCampaign(file?: File) {
    if (!file) return;
    if (rollTimer.current !== null) {
      setNotice("Bitte den laufenden Wurf abwarten.");
      return;
    }
    try {
      if (file.size > MAX_IMPORT_SIZE)
        throw new Error("Die Datei ist zu groß. Maximal 16 MB sind erlaubt.");
      setImportPreview(parseCampaign(await file.text()));
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Der Import ist fehlgeschlagen.",
      );
    }
  }
  function navigate(next: View) {
    setView(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function navigateFromOverview(next: View) {
    if (next === "map") setPrefs({ mapId: "bridge" });
    navigate(next);
  }
  function openCharacter(id: string) {
    setSelectedId(id);
    navigate("characters");
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Zum Inhalt springen
      </a>
      <aside className="sidebar">
        <button
          className="brand"
          aria-label="Würfelwerk Übersicht"
          onClick={() => navigate("overview")}
        >
          <span className="brand-mark">
            <D20 size={32} />
          </span>
          <span>
            Würfelwerk<small>DEIN DIGITALER SPIELTISCH</small>
          </span>
        </button>
        <div className="sidebar-campaign">
          <span className="eyebrow">DEINE KAMPAGNE</span>
          <button onClick={() => navigate("journal")}>
            <span className="campaign-initial">E</span>
            <span>{state.campaign.name}</span>
            <ChevronDown size={14} />
          </button>
          <span className="campaign-state">
            <span className="status-dot" />
            {state.combat.started
              ? "Kampf läuft · Runde " + state.combat.round
              : "Abenteuer in Vorbereitung"}
          </span>
        </div>
        <div className="nav-section-label">AM SPIELTISCH</div>
        <nav aria-label="Hauptnavigation">
          {navigation.map((n) => (
            <button
              key={n.id}
              className={"nav-item" + (view === n.id ? " active" : "")}
              aria-current={view === n.id ? "page" : undefined}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={19} />
              <span>{n.label}</span>
              {view === n.id && <span className="nav-active-dot" />}
              {n.id === "characters" && view !== n.id && (
                <small>{state.characters.length}</small>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className={"nav-item" + (view === "journal" ? " active" : "")}
            onClick={() => navigate("journal")}
          >
            <BookOpen size={18} />
            <span>Sitzungsnotizen</span>
          </button>
          <div className="local-note">
            <Laptop size={17} />
            <div>
              <strong>Euer Tisch. Eure Geschichte.</strong>
              <span>{online ? "Online-Tisch" : "Lokaler Spieltisch"} · v0.2</span>
            </div>
          </div>
          <div className="sidebar-signature">MIT FANTASIE GESPIELT.</div>
        </div>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Spieltisch</span>
            <ChevronRight size={13} />
            <strong>{activeLabel}</strong>
          </div>
          <div className="topbar-actions">
            {online ? (
              <button
                className={
                  "button subtle small-button table-button" +
                  (online.connected ? "" : " save-error")
                }
                onClick={() => setDialogOpen(true)}
              >
                {online.connected ? (
                  <Users size={15} />
                ) : (
                  <AlertCircle size={15} />
                )}
                {online.connected
                  ? online.present.length + " am Tisch"
                  : "Verbinde …"}
              </button>
            ) : (
              <span
                className={
                  "saved-indicator" + (local?.saveError ? " save-error" : "")
                }
              >
                {local?.saveError ? (
                  <AlertCircle size={14} />
                ) : (
                  <Check size={14} />
                )}
                <span>
                  {local?.saveError ? "Speicherhinweis" : "Lokal gespeichert"}
                </span>
              </span>
            )}
            {local && ONLINE && (
              <button
                className="button subtle small-button table-button"
                onClick={() => setDialogOpen(true)}
              >
                <Users size={15} />
                Online spielen
              </button>
            )}
            <div className="topbar-divider" />
            {local ? (
              <label className="role-select">
                <ShieldCheck size={16} />
                <select
                  aria-label="Ansicht wählen"
                  value={role}
                  onChange={(e) => {
                    local.setRole(e.target.value as Role);
                    setNotice("");
                  }}
                >
                  <option value="gm">Spielleiter</option>
                  <option value="player">Spieler</option>
                </select>
              </label>
            ) : (
              <span className="role-select">
                <ShieldCheck size={16} />
                {role === "gm"
                  ? "Spielleiter"
                  : state.characters.find((c) => c.id === ownId)?.name}
              </span>
            )}
            {local && role === "player" && (
              <select
                className="own-character-select"
                aria-label="Eigenen Charakter wählen"
                value={ownId}
                onChange={(e) => {
                  local.setOwnId(e.target.value);
                  setSelectedId(e.target.value);
                }}
              >
                {state.characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <button
              className="icon-button"
              disabled={!canUndo || !!pendingRoll}
              title="Letzte Änderung rückgängig machen"
              aria-label="Letzte Änderung rückgängig machen"
              onClick={async () => {
                const reply = await session.undo();
                setNotice(
                  reply.ok ? "Letzte Änderung zurückgenommen." : reply.error,
                );
              }}
            >
              <Undo2 size={18} />
            </button>
            {role === "gm" && (
              <>
                {local && (
                  <button
                    className="icon-button"
                    aria-label="Spielstand importieren"
                    title="Spielstand importieren"
                    onClick={() => importRef.current?.click()}
                  >
                    <Upload size={18} />
                  </button>
                )}
                <button
                  className="button subtle small-button export-button"
                  aria-label="Spielstand exportieren"
                  title="Spielstand exportieren"
                  onClick={exportCampaign}
                >
                  <Download size={15} />
                  <span>Exportieren</span>
                </button>
              </>
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {online && !online.connected && (
            <div className="error-banner" role="alert">
              <AlertCircle size={19} />
              <span>
                Verbindung unterbrochen. Du siehst den letzten bekannten Stand,
                bis der Tisch wieder antwortet.
              </span>
            </div>
          )}
          {local?.damaged && (
            <div className="error-banner" role="alert">
              <AlertCircle size={19} />
              <span>
                Ein gespeicherter Spielstand konnte nicht gelesen werden. Lade
                ihn als Datei herunter, bevor du ihn verwirfst.
              </span>
              <button
                className="button subtle small-button"
                onClick={() => download(local.damaged!, "wuerfelwerk-beschaedigt")}
              >
                Herunterladen
              </button>
              <button
                className="button ghost small-button"
                onClick={local.discardDamaged}
              >
                Verwerfen
              </button>
            </div>
          )}
          {local?.saveError && (
            <div className="error-banner" role="alert">
              <AlertCircle size={19} />
              <span>{local.saveError}</span>
              <button
                className="button subtle small-button"
                onClick={exportCampaign}
              >
                Sicherung exportieren
              </button>
            </div>
          )}
          {local && role === "player" && (
            <div className="role-preview">
              <ShieldCheck size={14} />
              Vorschau: So sieht ein Spieler euren Tisch.
            </div>
          )}
          {view === "overview" && (
            <Overview
              state={state}
              navigate={navigateFromOverview}
              role={role}
              ownId={ownId}
              online={!!online}
              openCharacter={openCharacter}
            />
          )}
          {view === "characters" && (
            <Characters
              state={state}
              act={act}
              selectedId={selectedId}
              select={setSelectedId}
              role={role}
              ownId={ownId}
              roll={roll}
            />
          )}
          {view === "dice" && (
            <DiceRoom
              state={state}
              role={role}
              roll={roll}
              pendingRoll={visiblePending}
            />
          )}
          {view === "inventory" && (
            <Inventory
              state={state}
              act={act}
              selectedId={selectedId}
              select={setSelectedId}
              role={role}
              ownId={ownId}
            />
          )}
          {view === "combat" && (
            <CombatView
              state={state}
              act={act}
              role={role}
              ownId={ownId}
            />
          )}
          {view === "map" && (
            <Atlas
              state={state}
              act={act}
              role={role}
              ownId={ownId}
              notify={setNotice}
              activeId={prefs.mapId}
              open={(mapId) => setPrefs({ mapId })}
              battleGrid={prefs.battleGrid}
              setBattleGrid={(battleGrid) => setPrefs({ battleGrid })}
            />
          )}
          {view === "journal" && (
            <Journal
              state={state}
              act={act}
              role={role}
              online={!!online}
              exportCampaign={exportCampaign}
              openImport={() => importRef.current?.click()}
            />
          )}
        </main>
        <footer className="app-footer">
          <span>
            <D20 size={17} />
            Würfelwerk
          </span>
          <span>Weniger verwalten. Mehr Abenteuer.</span>
          <button onClick={() => navigate("journal")}>
            {online ? "Sitzungsnotizen" : "Lokaler Spielstand"}
            <ArrowUpRight size={13} />
          </button>
        </footer>
      </div>
      {visiblePending && view !== "dice" && (
        <div className="floating-roll" role="status">
          <span>{visiblePending.label || "Die Würfel rollen …"}</span>
          <DiceTray result={visiblePending} rolling />
        </div>
      )}
      <input
        type="file"
        ref={importRef}
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          void importCampaign(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {notice && (
        <div className="toast" role="status">
          <D20 size={23} />
          <span>{notice}</span>
          <button
            className="icon-button"
            aria-label="Hinweis schließen"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {dialogOpen &&
        (seat ? (
          <TableDialog
            session={session}
            seat={seat}
            onClose={() => setDialogOpen(false)}
            notify={setNotice}
            exportCampaign={exportCampaign}
          />
        ) : (
          <OpenTableDialog
            session={session}
            onClose={() => setDialogOpen(false)}
          />
        ))}
      {importPreview && (
        <Modal
          title="Spielstand importieren"
          onClose={() => setImportPreview(null)}
        >
          <div className="import-summary">
            <BookOpen size={28} />
            <h3>{importPreview.campaign.name}</h3>
            <p>
              {importPreview.characters.length} Charaktere ·{" "}
              {importPreview.combat.participants.length} Kampfteilnehmer ·
              Sitzung {importPreview.campaign.session}
            </p>
            <p>
              Dieser Spielstand ersetzt den aktuellen Stand. Du kannst den
              Import anschließend über Rückgängig zurücknehmen.
            </p>
          </div>
          <div className="modal-actions">
            <button
              className="button ghost"
              onClick={() => setImportPreview(null)}
            >
              Abbrechen
            </button>
            <button
              className="button primary"
              onClick={async () => {
                if (
                  !(await act({
                    type: "campaign.replace",
                    state: importPreview,
                  }))
                )
                  return;
                setSelectedId(importPreview.characters[0]?.id || "");
                setImportPreview(null);
                setNotice("Spielstand erfolgreich importiert.");
              }}
            >
              <Check size={16} />
              Spielstand übernehmen
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
