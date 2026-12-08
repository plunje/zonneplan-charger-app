import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import NextMomentCard from '../../src/components/NextMomentCard';
import { homeView, TargetCard } from '../../src/view/home-view';
import type { PlanView } from '../../src/services/api-client';
import { link, plan } from '../view/fixtures';

const NOW = new Date('2026-11-02T20:00:00Z');
const weeklyTarget = plan().target!;
const manual = plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'app', adjustmentId: 'a1' } });
const withoutAdjustment = plan({ target: { ...weeklyTarget, source: 'one-off', origin: 'zonneplan' } });

function renderCard(p: PlanView = plan(), busy = false) {
  const handlers = { onSkip: vi.fn(), onUndo: vi.fn(), onPickMoment: vi.fn(), onPlan: vi.fn(), onReload: vi.fn() };
  render(<NextMomentCard view={homeView(p, link(), NOW) as TargetCard} plan={p} busy={busy} {...handlers} />);
  return handlers;
}

const pencil = () => screen.getByRole('button', { name: 'Laadmoment wijzigen' });
const queryMenu = () => screen.queryByRole('group', { name: 'Laadmoment wijzigen' });

/** Taps the pencil and returns the menu that opened */
function openMenu() {
  fireEvent.click(pencil());
  return within(queryMenu()!);
}

describe('NextMomentCard target actions', () => {
  afterEach(cleanup);

  it('shows the moment without repeating the weekday', () => {
    renderCard();
    expect(screen.getByText('di 3 nov 07:30')).toBeTruthy();
    expect(screen.queryByText('Dinsdag')).toBeNull();
  });

  it('shows no notice or re-set button after Zonneplan cleared the plan', () => {
    renderCard(plan({ carConnected: true, planStatus: 'cleared' }));
    expect(screen.queryByText('Geen laadplan in Zonneplan')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Opnieuw instellen' })).toBeNull();
    expect(screen.getByText('Geen actief laadplan in Zonneplan')).toBeTruthy();
  });

  it('has no large action buttons below the moment', () => {
    renderCard();
    expect(screen.queryByRole('button', { name: 'Sla over' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ander moment kiezen' })).toBeNull();
  });

  it('skips a weekly moment with one tap on the bin', () => {
    const { onSkip, onUndo } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Dit moment overslaan' }));
    expect(onSkip).toHaveBeenCalledWith('2026-11-03T07:30');
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('removes a manual moment with one tap on the bin', () => {
    const { onSkip, onUndo } = renderCard(manual);
    fireEvent.click(screen.getByRole('button', { name: 'Handmatig moment verwijderen' }));
    expect(onUndo).toHaveBeenCalledWith('a1');
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('keeps the menu closed until the pencil is tapped', () => {
    renderCard();
    expect(queryMenu()).toBeNull();
    expect(pencil().getAttribute('aria-expanded')).toBe('false');
    openMenu();
    expect(pencil().getAttribute('aria-expanded')).toBe('true');
  });

  it('opens the moment sheet from the menu and closes the menu', () => {
    const { onPickMoment } = renderCard();
    fireEvent.click(openMenu().getByRole('button', { name: 'Ander moment kiezen' }));
    expect(onPickMoment).toHaveBeenCalledOnce();
    expect(queryMenu()).toBeNull();
  });

  it('skips a weekly moment from the menu', () => {
    const { onSkip } = renderCard();
    fireEvent.click(openMenu().getByRole('button', { name: 'Dit moment overslaan' }));
    expect(onSkip).toHaveBeenCalledWith('2026-11-03T07:30');
    expect(queryMenu()).toBeNull();
  });

  it('removes a manual moment from the menu', () => {
    const { onUndo } = renderCard(manual);
    fireEvent.click(openMenu().getByRole('button', { name: 'Handmatig moment wissen' }));
    expect(onUndo).toHaveBeenCalledWith('a1');
  });

  it('offers only another moment when the target cannot be skipped or removed', () => {
    renderCard(withoutAdjustment);
    expect(screen.queryByRole('button', { name: /overslaan|verwijderen/ })).toBeNull();
    const menu = openMenu();
    expect(menu.getAllByRole('button').map((b) => b.textContent)).toEqual(['Ander moment kiezen']);
  });

  it('closes the menu on Escape and returns focus to the pencil', () => {
    renderCard();
    const menu = openMenu();
    fireEvent.keyDown(menu.getByRole('button', { name: 'Ander moment kiezen' }), { key: 'Escape' });
    expect(queryMenu()).toBeNull();
    expect(document.activeElement).toBe(pencil());
  });

  it('disables the actions while a change is running', () => {
    renderCard(plan(), true);
    expect((pencil() as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Dit moment overslaan' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
