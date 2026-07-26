import { config } from '../config/env.js';
import type { ScheduledService } from '../features/scheduled/scheduled.service.js';

/**
 * In-process delivery ticker (single-node, like the WS heartbeat). Runs boot stale-recovery once,
 * then polls for due scheduled messages. Reentrancy-guarded; errors are caught so a bad tick can
 * never take down the process that also serves the app.
 */
export function startScheduler(service: ScheduledService): () => void {
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return; // never overlap ticks
    running = true;
    try {
      await service.deliverDue();
    } catch (err) {
      console.error('scheduler tick error:', err);
    } finally {
      running = false;
    }
  };

  // Boot recovery: reclaim rows a crash left in 'sending'. Best-effort.
  service.reclaimStale().catch((err) => {
    console.error('scheduler boot reclaim error:', err);
  });

  const interval = setInterval(() => void tick(), config.SCHEDULE_TICK_MS);

  return () => {
    stopped = true;
    clearInterval(interval);
  };
}
