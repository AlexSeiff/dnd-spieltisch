import {
  BookOpen,
  Download,
  Upload,
  FolderHeart,
  Feather,
} from "lucide-react";
import type { CampaignState, Role } from "../domain/types";
import { NumberInput, useDraftText } from "../components/ui";
import type { Act } from "../components/ui";

export function Journal({
  state,
  act,
  role,
  online,
  exportCampaign,
  openImport,
}: {
  state: CampaignState;
  act: Act;
  role: Role;
  online: boolean;
  exportCampaign: () => void;
  openImport: () => void;
}) {
  const name = useDraftText(state.campaign.name, (name) =>
      act({ type: "campaign.update", changes: { name } }),
    ),
    chapter = useDraftText(state.campaign.chapter, (chapter) =>
      act({ type: "campaign.update", changes: { chapter } }),
    ),
    notes = useDraftText(state.campaign.notes, (notes) =>
      act({ type: "campaign.update", changes: { notes } }),
    ),
    encounter = useDraftText(state.combat.name, (name) =>
      act({ type: "combat.rename", name }),
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">KEIN GUTER FADEN GEHT VERLOREN</div>
          <h1>
            Sitzungsnotizen<span className="heading-dot">.</span>
          </h1>
          <p>Ein Platz für offene Fragen, neue Spuren und große Pläne.</p>
        </div>
        <span className="badge green">Automatisch gespeichert</span>
      </div>
      {role === "player" ? (
        <section className="card journal-player">
          <BookOpen size={32} />
          <h2>Die Notizen des Spielleiters</h2>
          <p>
            Hier sammelt der Spielleiter seine Vorbereitung. Gemeinsame Notizen
            kommen in einer späteren Version hinzu.
          </p>
        </section>
      ) : (
        <div className="journal-layout">
          <div className="journal-main">
            <section className="card campaign-settings">
              <div className="card-heading">
                <h2>
                  <BookOpen size={18} />
                  Kampagne & Vorbereitung
                </h2>
              </div>
              <div className="journal-form">
                <label className="field">
                  Kampagnenname
                  <input
                    maxLength={150}
                    {...name}
                  />
                </label>
                <div className="form-grid">
                  <label className="field">
                    Kapitel
                    <input
                      maxLength={150}
                      {...chapter}
                    />
                  </label>
                  <label className="field">
                    Sitzung
                    <NumberInput
                      min={1}
                      max={9999}
                      value={state.campaign.session}
                      onCommit={(session) =>
                        act({ type: "campaign.update", changes: { session } })
                      }
                    />
                  </label>
                </div>
                <label className="field">
                  Begegnung
                  <input
                    maxLength={150}
                    {...encounter}
                  />
                </label>
              </div>
            </section>
            <section className="notebook" aria-label="Abenteuer-Notizbuch">
              <div className="notebook-binding" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <div className="book-ribbon" aria-hidden="true" />
              <div className="notebook-page">
                <header className="notebook-heading">
                  <span>AUFZEICHNUNGEN EINES ABENTEUERS</span>
                  <span>
                    Sitzung {String(state.campaign.session).padStart(2, "0")}
                  </span>
                </header>
                <div className="notebook-title">
                  <Feather size={25} />
                  <h2>Was uns in Erinnerung bleibt …</h2>
                </div>
                <label className="notebook-label" htmlFor="session-notes">
                  SL-Notizen
                </label>
                <textarea
                  id="session-notes"
                  className="notebook-writing"
                  rows={13}
                  maxLength={100000}
                  {...notes}
                  placeholder="Liebes Abenteuerbuch, heute …"
                  spellCheck
                  lang="de"
                />
                <footer className="notebook-footer">
                  <span>Die Asche vergeht. Die Geschichten bleiben.</span>
                  <span>✦</span>
                </footer>
              </div>
            </section>
          </div>
          <aside>
            <section className="card backup-card">
              <span className="action-icon sage">
                <FolderHeart size={25} />
              </span>
              <h2>Ein sicherer Platz für eure Geschichte.</h2>
              <p>
                {online
                  ? "Euer Spielstand liegt auf dem Server. Exportiere ihn regelmäßig als Datei, um ihn zu sichern."
                  : "Dein Spielstand liegt im Browser auf diesem Gerät. Exportiere ihn regelmäßig als Datei, um ihn zu sichern oder auf ein anderes Gerät mitzunehmen."}
              </p>
              <button className="button primary" onClick={exportCampaign}>
                <Download size={17} />
                Spielstand exportieren
              </button>
              {!online && (
                <button className="button subtle" onClick={openImport}>
                  <Upload size={17} />
                  Spielstand importieren
                </button>
              )}
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
