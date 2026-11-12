import { useNowSecond } from "../../hooks/useNowSecond";
import { BotIcon, CheckIcon, CircleAlertIcon } from "lucide-react";
import styles from "./canvas.module.css";
export function CanvasActivity({
  label,
  active,
  startedAt,
  lastEventAt,
  onStop,
  completedTools,
  attention,
}: {
  label: string;
  completedTools: number;
  attention: boolean;
  active: boolean;
  startedAt: string | null;
  lastEventAt: number | null;
  onStop?: (() => void) | undefined;
}) {
  const now = useNowSecond();
  const elapsed = startedAt ? Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)) : 0;
  const quiet = active && lastEventAt !== null && now - lastEventAt > 45000;
  return (
    <div className={styles["canvas-activity"]}>
      <div role="status">
        <span className={styles["canvas-activity-icon"]}>
          {quiet || attention ? (
            <CircleAlertIcon size={16} />
          ) : active ? (
            <BotIcon size={16} />
          ) : (
            <CheckIcon size={16} />
          )}
        </span>
        <strong>{label}</strong>
        {active && (
          <small aria-label="Elapsed time">
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
          </small>
        )}
      </div>
      {completedTools > 0 && (
        <details>
          <summary>Activity details</summary>
          <small>
            {completedTools} tool {completedTools === 1 ? "step" : "steps"} completed
          </small>
        </details>
      )}
      {quiet && (
        <p>
          No new activity for {Math.floor((now - lastEventAt!) / 1000)}s. The agent may be waiting
          on its provider. Open the discussion for details, or stop and retry.
        </p>
      )}
      {active && onStop && (
        <button className={styles["canvas-apply"]} onClick={onStop}>
          Stop request
        </button>
      )}
    </div>
  );
}
