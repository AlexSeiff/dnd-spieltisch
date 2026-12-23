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
import type { Actor, GameAction } from "./domain/actions";
import { parseCampaign, MAX_IMPORT_SIZE } from "./domain/storage";
import { useCampaign } from "./hooks/useCampaign";
import { usePrefs } from "./hooks/usePrefs";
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
export default function App() {
  const [prefs, setPrefs] = usePrefs();
  const { role } = prefs;
  const campaign = useCampaign();
  const { damaged, saveError } = campaign;
  const ownId =
    campaign.state.characters.find((c) => c.id === prefs.ownId)?.id ||
    campaign.state.characters[0]?.id ||
    "";
  const actor: Actor = {
    role,
    characterId: role === "player" ? ownId || null : null,
  };
  const canUndo = campaign.canUndo(actor);
  const [view, setView] = useState<View>("overview");
  const [selectedId, setSelectedId] = useState(ownId);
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
        ...campaign.state,
        rolls: campaign.state.rolls.filter((r) => r.id !== pendingRoll.id),
      }
    : campaign.state;
  const importRef = useRef<HTMLInputElement>(null);
  const activeLabel =
    navigation.find((n) => n.id === view)?.label || "Sitzungsnotizen";
  useEffect(() => {
    if (notice) {
      const timer = window.setTimeout(() => setNotice(""), 6500);
      return () => window.clearTimeout(timer);
    }
  }, [notice]);
  const roll: Roll = (formula, label = "", mode = "normal", secret = false) => {
    if (rollTimer.current !== null) return;
    const outcome = campaign.perform(
      {
        type: "dice.roll",
        formula,
        label,
        mode,
        secret: role === "gm" && secret,
      },
      actor,
    );
    if (!outcome.ok) {
      setNotice(outcome.error);
      return;
    }
    const result = outcome.table.state.rolls[0];
    setNotice("");
    setPendingRoll(result);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? 120
      : ROLL_DURATION;
    rollTimer.current = window.setTimeout(() => {
      setPendingRoll(null);
      rollTimer.current = null;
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
  function act(action: GameAction) {
    const outcome = campaign.perform(action, actor);
    if (!outcome.ok) setNotice(outcome.error);
    return outcome.ok;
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
  function exportCampaign() {
    download(JSON.stringify(campaign.state, null, 2), "wuerfelwerk");
    setNotice("Spielstand als JSON exportiert.");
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
              <span>Lokaler Prototyp · v0.1</span>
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
            <span className={"saved-indicator" + (saveError ? " save-error" : "")}>
              {saveError ? <AlertCircle size={14} /> : <Check size={14} />}
              <span>{saveError ? "Speicherhinweis" : "Lokal gespeichert"}</span>
            </span>
            <div className="topbar-divider" />
            <label className="role-select">
              <ShieldCheck size={16} />
              <select
                aria-label="Ansicht wählen"
                value={role}
                onChange={(e) => {
                  setPrefs({ role: e.target.value as Role });
                  setNotice("");
                }}
              >
                <option value="gm">Spielleiter</option>
                <option value="player">Spieler</option>
              </select>
            </label>
            {role === "player" && (
              <select
                className="own-character-select"
                aria-label="Eigenen Charakter wählen"
                value={ownId}
                onChange={(e) => {
                  setPrefs({ ownId: e.target.value });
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
              onClick={() => {
                const outcome = campaign.undo(actor);
                setNotice(
                  outcome.ok
                    ? "Letzte Änderung zurückgenommen."
                    : outcome.error,
                );
              }}
            >
              <Undo2 size={18} />
            </button>
            {role === "gm" && (
              <>
                <button
                  className="icon-button"
                  aria-label="Spielstand importieren"
                  title="Spielstand importieren"
                  onClick={() => importRef.current?.click()}
                >
                  <Upload size={18} />
                </button>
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
          {damaged && (
            <div className="error-banner" role="alert">
              <AlertCircle size={19} />
              <span>
                Ein gespeicherter Spielstand konnte nicht gelesen werden. Lade
                ihn als Datei herunter, bevor du ihn verwirfst.
              </span>
              <button
                className="button subtle small-button"
                onClick={() => download(damaged, "wuerfelwerk-beschaedigt")}
              >
                Herunterladen
              </button>
              <button
                className="button ghost small-button"
                onClick={campaign.discardDamaged}
              >
                Verwerfen
              </button>
            </div>
          )}
          {saveError && (
            <div className="error-banner" role="alert">
              <AlertCircle size={19} />
              <span>{saveError}</span>
              <button
                className="button subtle small-button"
                onClick={exportCampaign}
              >
                Sicherung exportieren
              </button>
            </div>
          )}
          {role === "player" && (
            <div className="role-preview">
              <ShieldCheck size={14} />
              Lokale Spieleransicht · Rollen dienen hier zur Vorschau.
              Online-Zugriffsrechte folgen später.
            </div>
          )}
          {view === "overview" && (
            <Overview
              state={state}
              navigate={navigateFromOverview}
              role={role}
              ownId={ownId}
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
            Lokaler Spielstand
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
              onClick={() => {
                if (!act({ type: "campaign.replace", state: importPreview }))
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
