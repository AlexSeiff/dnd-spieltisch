import { useState } from "react";
import {
  Plus,
  Swords,
  Play,
  SkipForward,
  Heart,
  Shield,
  Dices,
  Skull,
  X,
  Flag,
  History,
  Eye,
  EyeOff,
} from "lucide-react";
import type { CampaignState, Role } from "../domain/types";
import { CONDITIONS } from "../domain/types";
import { orderParticipants, uid } from "../domain/rules";
import {
  Avatar,
  HpBar,
  Modal,
  Empty,
  NumberInput,
  timeLabel,
} from "../components/ui";
import type { Act } from "../components/ui";

export function CombatView({
  state,
  act,
  role,
  ownId,
}: {
  state: CampaignState;
  act: Act;
  role: Role;
  ownId: string;
}) {
  const [selectedId, setSelectedId] = useState(
    state.combat.activeId || state.combat.participants[0]?.id || "",
  );
  const [amount, setAmount] = useState(5);
  const [addOpen, setAddOpen] = useState(false);
  const [condition, setCondition] = useState("");
  const ordered = orderParticipants(state.combat.participants);
  const selected = ordered.find((p) => p.id === selectedId) || ordered[0];
  const active = ordered.find((p) => p.id === state.combat.activeId);
  const editable =
    selected && (role === "gm" || selected.characterId === ownId);
  const reveal = selected && (role === "gm" || selected.kind === "hero");
  const monsters = ordered.filter((p) => p.kind === "monster");
  async function addMonster(form: HTMLFormElement) {
    const data = new FormData(form),
      id = uid();
    const added = await act({
      type: "combat.addMonster",
      monster: {
        id,
        name: String(data.get("name")),
        maxHp: Number(data.get("hp")),
        ac: Number(data.get("ac")),
        dexterity: Number(data.get("dexterity")),
        initiative: Number(data.get("initiative")),
        hidden: data.get("hidden") === "on",
      },
    });
    if (!added) return;
    setSelectedId(id);
    setAddOpen(false);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">JEDER ZUG ZÄHLT</div>
          <h1>
            Kampfübersicht<span className="heading-dot">.</span>
          </h1>
          <p>
            Initiative, Trefferpunkte und Zustände. Behalte das Gefecht im
            Blick.
          </p>
        </div>
        {role === "gm" && (
          <button
            className="button subtle"
            disabled={ordered.length >= 200}
            onClick={() => setAddOpen(true)}
          >
            <Plus size={17} />
            Monster hinzufügen
          </button>
        )}
      </div>
      <section className="combat-control card">
        <div className="encounter-control-title">
          <span className="action-icon red">
            <Swords size={23} />
          </span>
          <div>
            <span className="eyebrow">AKTUELLE BEGEGNUNG</span>
            <h2>{state.combat.name || "Kein Kampf im Gange"}</h2>
            <p>
              {monsters.filter((p) => p.hp > 0).length} / {monsters.length}{" "}
              Gegner kampffähig · {state.characters.length} Helden
            </p>
          </div>
        </div>
        <div className="combat-turn">
          <span>RUNDE</span>
          <b>{String(state.combat.round).padStart(2, "0")}</b>
        </div>
        {role === "gm" && (
          <div className="button-group">
            {state.combat.started && (
              <button
                className="icon-button"
                title="Kampf beenden und Rundenzähler zurücksetzen"
                aria-label="Kampf beenden"
                onClick={() => act({ type: "combat.end" })}
              >
                <Flag size={19} />
              </button>
            )}
            <button
              className="button primary"
              onClick={() => act({ type: "combat.advance" })}
              disabled={!ordered.some((p) => p.kind === "hero" || p.hp > 0)}
            >
              {state.combat.started ? (
                <SkipForward size={18} />
              ) : (
                <Play size={18} />
              )}{" "}
              {state.combat.started ? "Nächster Zug" : "Kampf starten"}
            </button>
          </div>
        )}
      </section>
      {state.combat.started && (
        <div className="active-turn-notice">
          <span className="status-dot" />
          <strong>{active?.name || "Der Spielleiter"}</strong> ist am Zug.
          <span>Runde {state.combat.round}</span>
        </div>
      )}
      <div className="combat-layout">
        <section className="card combat-list">
          <div className="card-heading">
            <h2>
              <Swords size={18} />
              Initiativreihenfolge
            </h2>
            {monsters.some((p) => p.hidden) && (
              <button
                className="button ghost small-button"
                onClick={() =>
                  act({
                    type: "combat.setHidden",
                    participantIds: monsters.map((p) => p.id),
                    hidden: false,
                  })
                }
              >
                <Eye size={15} />
                Alle zeigen
              </button>
            )}
            {role === "gm" && (
              <button
                className="button ghost small-button"
                onClick={() => act({ type: "combat.rollInitiative" })}
                disabled={!ordered.length || state.combat.started}
                title={
                  state.combat.started
                    ? "Initiative wird einmal zu Kampfbeginn gewürfelt"
                    : undefined
                }
              >
                <Dices size={15} />
                Alle würfeln
              </button>
            )}
          </div>
          <div className="combat-table-heading">
            <span>INIT.</span>
            <span>TEILNEHMER</span>
            <span>RK</span>
          </div>
          {!ordered.length && (
            <Empty>Füge einen Charakter oder ein Monster hinzu.</Empty>
          )}
          {ordered.map((p) => (
            <div
              key={p.id}
              className={
                "combat-row" +
                (p.id === selected?.id ? " selected" : "") +
                (p.id === active?.id ? " active" : "") +
                (p.hp === 0 ? " defeated" : "")
              }
            >
              {role === "gm" ? (
                <NumberInput
                  className="initiative-input"
                  aria-label={"Initiative " + p.name}
                  min={-100}
                  max={1000}
                  value={p.initiative}
                  onCommit={(initiative) =>
                    act({
                      type: "combat.setInitiative",
                      participantId: p.id,
                      initiative,
                    })
                  }
                />
              ) : (
                <span className="initiative-input">{p.initiative}</span>
              )}
              <button
                className="combat-select"
                onClick={() => {
                  setSelectedId(p.id);
                  setCondition("");
                }}
                aria-label={p.name + " auswählen"}
              >
                <Avatar
                  name={p.name}
                  color={p.color}
                  monster={p.kind === "monster"}
                />
                <span className="combat-name">
                  <strong>
                    {p.name}
                    {p.id === active?.id && (
                      <span className="turn-label">AM ZUG</span>
                    )}
                  </strong>
                  <span>
                    {p.kind === "hero"
                      ? "Spielercharakter"
                      : p.hp === 0
                        ? "Besiegt"
                        : "Monster"}
                    {p.hidden && " · Verborgen"}
                    {p.conditions.length > 0 && " · " + p.conditions.join(", ")}
                  </span>
                  {(role === "gm" || p.kind === "hero") && (
                    <HpBar hp={p.hp} maxHp={p.maxHp} />
                  )}
                </span>
                <span className="combat-hp">
                  {role === "gm" || p.kind === "hero" ? (
                    <>
                      <b>{p.hp}</b>
                      <small> / {p.maxHp} TP</small>
                      {p.tempHp > 0 && <em>+{p.tempHp} temp.</em>}
                    </>
                  ) : (
                    <span className="muted">? TP</span>
                  )}
                </span>
              </button>
              <span className="armor-value">
                <Shield size={14} />
                {role === "gm" || p.kind === "hero" ? p.ac : "?"}
              </span>
            </div>
          ))}
        </section>
        <aside className="combat-detail card">
          {selected ? (
            <>
              <div className="card-heading">
                <h2>
                  {selected.kind === "monster" ? (
                    <Skull size={18} />
                  ) : (
                    <Heart size={18} />
                  )}
                  Teilnehmer
                </h2>
                <span className="badge">
                  {selected.kind === "monster" ? "Monster" : "Held"}
                </span>
              </div>
              <div className="selected-combatant">
                <Avatar
                  name={selected.name}
                  color={selected.color}
                  monster={selected.kind === "monster"}
                />
                <h3>{selected.name}</h3>
                {reveal ? (
                  <>
                    <div className="hp-large">
                      <b>{selected.hp}</b>
                      <span>/ {selected.maxHp} TP</span>
                    </div>
                    <HpBar hp={selected.hp} maxHp={selected.maxHp} />
                  </>
                ) : (
                  <p className="muted">
                    Die Werte dieses Gegners kennt der Spielleiter.
                  </p>
                )}
              </div>
              {editable && (
                <div className="damage-controls">
                  <label className="field">
                    Schaden / Heilung
                    <input
                      aria-label="Schaden oder Heilung Betrag"
                      type="number"
                      min={1}
                      max={100000}
                      value={amount}
                      onChange={(e) => setAmount(Number(e.target.value))}
                    />
                  </label>
                  <div className="button-group">
                    <button
                      className="button danger"
                      disabled={
                        !Number.isInteger(amount) ||
                        amount < 1 ||
                        amount > 100000
                      }
                      onClick={() =>
                        act({
                          type: "combat.adjustHp",
                          participantId: selected.id,
                          amount: -amount,
                        })
                      }
                    >
                      − Schaden
                    </button>
                    <button
                      className="button subtle"
                      disabled={
                        !Number.isInteger(amount) ||
                        amount < 1 ||
                        amount > 100000
                      }
                      onClick={() =>
                        act({
                          type: "combat.adjustHp",
                          participantId: selected.id,
                          amount,
                        })
                      }
                    >
                      + Heilung
                    </button>
                  </div>
                  <label className="field temp-hp">
                    Temporäre Trefferpunkte
                    <NumberInput
                      key={selected.id}
                      min={0}
                      max={100000}
                      value={selected.tempHp}
                      onCommit={(tempHp) =>
                        act({
                          type: "combat.setTempHp",
                          participantId: selected.id,
                          tempHp,
                        })
                      }
                    />
                  </label>
                </div>
              )}
              <div className="conditions-section">
                <h3>Zustände</h3>
                <div className="condition-tags">
                  {selected.conditions.length ? (
                    selected.conditions.map((c) => (
                      <span className="condition-tag" key={c}>
                        {c}
                        {editable && (
                          <button
                            aria-label={c + " entfernen"}
                            onClick={() =>
                              act({
                                type: "combat.setCondition",
                                participantId: selected.id,
                                condition: c,
                                active: false,
                              })
                            }
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    ))
                  ) : (
                    <span className="muted">Keine aktiven Zustände.</span>
                  )}
                </div>
                {editable && (
                  <select
                    aria-label="Zustand hinzufügen"
                    value={condition}
                    onChange={(e) => {
                      const value = e.target.value;
                      setCondition("");
                      if (value)
                        act({
                          type: "combat.setCondition",
                          participantId: selected.id,
                          condition: value,
                          active: true,
                        });
                    }}
                  >
                    <option value="">+ Zustand hinzufügen</option>
                    {CONDITIONS.filter(
                      (c) => !selected.conditions.includes(c),
                    ).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
              </div>
              {role === "gm" && selected.kind === "monster" && (
                <button
                  className="button subtle remove-participant"
                  onClick={() =>
                    act({
                      type: "combat.setHidden",
                      participantIds: [selected.id],
                      hidden: !selected.hidden,
                    })
                  }
                >
                  {selected.hidden ? <Eye size={14} /> : <EyeOff size={14} />}
                  {selected.hidden ? "Spielern zeigen" : "Vor Spielern verbergen"}
                </button>
              )}
              {role === "gm" && selected.kind === "monster" && (
                <button
                  className="button ghost remove-participant"
                  onClick={() =>
                    act({
                      type: "combat.removeMonster",
                      participantId: selected.id,
                    })
                  }
                >
                  <X size={14} />
                  Aus Begegnung entfernen
                </button>
              )}
            </>
          ) : (
            <Empty>Wähle einen Teilnehmer aus.</Empty>
          )}
        </aside>
      </div>
      <section className="card history-card">
        <div className="card-heading">
          <h2>
            <History size={18} />
            Kampfverlauf
          </h2>
          <span className="muted">Letzte 150 Ereignisse</span>
        </div>
        {!state.combat.events.length ? (
          <Empty>
            Starte den Kampf – hier wird eure Begegnung festgehalten.
          </Empty>
        ) : (
          <div className="combat-events">
            {state.combat.events.slice(0, 30).map((event) => (
              <div key={event.id}>
                <time>{timeLabel(event.time)}</time>
                <span>{event.text}</span>
              </div>
            ))}
          </div>
        )}
      </section>
      {addOpen && (
        <Modal title="Monster hinzufügen" onClose={() => setAddOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void addMonster(e.currentTarget);
            }}
          >
            <label className="field">
              Name
              <input
                autoFocus
                required
                maxLength={100}
                name="name"
                placeholder="z. B. Höhlentroll"
              />
            </label>
            <div className="form-grid">
              {[
                {
                  name: "hp",
                  label: "Trefferpunkte",
                  min: 1,
                  max: 100000,
                  value: 12,
                },
                {
                  name: "ac",
                  label: "Rüstungsklasse",
                  min: 0,
                  max: 100,
                  value: 12,
                },
                {
                  name: "dexterity",
                  label: "Geschicklichkeit",
                  min: 1,
                  max: 30,
                  value: 10,
                },
                {
                  name: "initiative",
                  label: "Initiative",
                  min: -100,
                  max: 1000,
                  value: 10,
                },
              ].map((f) => (
                <label className="field" key={f.name}>
                  {f.label}
                  <input
                    type="number"
                    name={f.name}
                    min={f.min}
                    max={f.max}
                    required
                    defaultValue={f.value}
                  />
                </label>
              ))}
            </div>
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="hidden"
                defaultChecked={!state.combat.started}
              />
              Vor Spielern verbergen
            </label>
            <div className="modal-actions">
              <button
                className="button ghost"
                type="button"
                onClick={() => setAddOpen(false)}
              >
                Abbrechen
              </button>
              <button className="button primary" type="submit">
                <Plus size={16} />
                Hinzufügen
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
