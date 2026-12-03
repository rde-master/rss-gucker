import { describe, expect, it, vi } from 'vitest';
import { createUpdateScheduler, RETURN_WINDOW_MS } from './updateScheduler';

function setup() {
  const env = { hidden: false, busy: false, time: 0 };
  const scheduler = createUpdateScheduler({
    isHidden: () => env.hidden,
    isBusy: () => env.busy,
    now: () => env.time,
  });
  return { env, scheduler, run: vi.fn() };
}

describe('update scheduler', () => {
  it('applies right away just after opening the page', () => {
    const { env, scheduler, run } = setup();
    env.time = RETURN_WINDOW_MS - 1;
    scheduler.updateReady(run);
    expect(run).toHaveBeenCalledOnce();
    expect(scheduler.pending).toBe(false);
  });

  it('waits while the user is reading and applies on navigation', () => {
    const { env, scheduler, run } = setup();
    env.time = RETURN_WINDOW_MS + 1;
    scheduler.updateReady(run);
    expect(run).not.toHaveBeenCalled();
    expect(scheduler.pending).toBe(true);
    scheduler.navigated();
    expect(run).toHaveBeenCalledOnce();
    scheduler.navigated();
    expect(run).toHaveBeenCalledOnce();
  });

  it('applies when the tab goes to the background or the user returns', () => {
    const { env, scheduler, run } = setup();
    env.time = 60_000;
    scheduler.updateReady(run);
    env.hidden = true;
    scheduler.hidden();
    expect(run).toHaveBeenCalledOnce();

    const second = vi.fn();
    env.hidden = true;
    scheduler.updateReady(second);
    expect(second).toHaveBeenCalledOnce();
  });

  it('never interrupts an open dialog or a running input', () => {
    const { env, scheduler, run } = setup();
    env.busy = true;
    scheduler.updateReady(run);
    scheduler.hidden();
    scheduler.visible();
    scheduler.navigated();
    expect(run).not.toHaveBeenCalled();
    env.busy = false;
    scheduler.visible();
    expect(run).toHaveBeenCalledOnce();
  });
});
