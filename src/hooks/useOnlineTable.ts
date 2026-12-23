import { useEffect, useRef, useState } from "react";
import type { TableView } from "../domain/protocol";
import type { Session } from "../session";
import { Connection } from "../online/connection";
import type { Status } from "../online/connection";
import type { Seat } from "../online/seats";

export function useOnlineTable(seat: Seat): {
  status: Status;
  session: Session | null;
} {
  const [view, setView] = useState<TableView | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const connection = useRef<Connection | null>(null);
  useEffect(() => {
    const current = new Connection(seat, setView, setStatus);
    connection.current = current;
    return () => current.close();
  }, [seat]);
  if (!view) return { status, session: null };
  const request: Connection["request"] = (message) =>
    connection.current!.request(message);
  return {
    status,
    session: {
      state: view.state,
      actor: view.actor,
      canUndo: view.canUndo && status === "open",
      perform: (action) => request({ type: "act", action }),
      undo: () => request({ type: "undo" }),
      online: {
        tableId: seat.tableId,
        connected: status === "open",
        present: view.present,
        invites: view.invites || {},
        renewInvite: (characterId) =>
          request({ type: "renewInvite", characterId }),
        deleteTable: () => request({ type: "deleteTable" }),
      },
    },
  };
}
