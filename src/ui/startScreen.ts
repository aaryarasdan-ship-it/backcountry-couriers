import { User } from 'firebase/auth';
import { isFirebaseConfigured } from '../game/firebase';

export interface StartScreenCallbacks {
  onGoogleSignIn: () => Promise<void>;
  onContinueSignedIn: () => void;
  onPlayAsGuest: () => void;
  onSignOut: () => Promise<void>;
}

export interface SavePreview {
  cash: number;
  deliveries: number;
  ownedCount: number;
}

/**
 * Full-screen translucent start overlay floating over the live golden-hour 3D HQ scene.
 * Supports Google Sign-In via Firebase (cloud save) or Guest Play (localStorage fallback).
 */
export class StartScreen {
  private readonly root: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly authBoxEl: HTMLElement;
  private readonly googleBtn: HTMLButtonElement;
  private readonly guestBtn: HTMLButtonElement;
  private readonly callbacks: StartScreenCallbacks;
  public isOpen = true;

  constructor(parent: HTMLElement, callbacks: StartScreenCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'start-overlay';
    this.root.innerHTML = `
      <div class="start-backdrop"></div>
      <div class="start-card">
        <div class="start-kicker">NEW ZEALAND OFFROAD DELIVERY</div>
        <h1 class="start-title">BACKCOUNTRY<br/>COURIERS</h1>
        <p class="start-sub">
          1.8 km alpine valley · Realistic 4×4 physics · Switchback trails · 16 backcountry drop-offs
        </p>

        <div class="start-auth-box" id="start-auth-box"></div>

        <div class="start-actions">
          <button class="start-btn google" id="btn-start-google">
            <svg class="google-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            </svg>
            <span>Sign in with Google</span>
          </button>

          <button class="start-btn guest" id="btn-start-guest">
            Play as Guest (Local Save)
          </button>
        </div>

        <div class="start-status" id="start-status">
          ${
            isFirebaseConfigured
              ? 'Sign in with Google to sync cash, vehicles, upgrades & active deliveries across devices.'
              : 'Cloud save not configured yet — add Firebase env vars to enable Google Sign-In, or play as Guest.'
          }
        </div>

        <div class="start-controls">
          <span><kbd>W/A/S/D</kbd> Drive</span>
          <span><kbd>Space</kbd> Park Brake</span>
          <span><kbd>O</kbd> Depot</span>
          <span><kbd>B</kbd> Garage</span>
          <span><kbd>Tab</kbd> Map</span>
        </div>
      </div>
    `;

    parent.appendChild(this.root);

    this.statusEl = this.root.querySelector('#start-status')!;
    this.authBoxEl = this.root.querySelector('#start-auth-box')!;
    this.googleBtn = this.root.querySelector('#btn-start-google')!;
    this.guestBtn = this.root.querySelector('#btn-start-guest')!;

    if (!isFirebaseConfigured) {
      this.googleBtn.disabled = true;
      this.googleBtn.title = 'Add VITE_FIREBASE_* environment variables to enable Google Sign-In';
    }

    this.googleBtn.addEventListener('click', async () => {
      if (this.googleBtn.dataset.mode === 'continue') {
        this.callbacks.onContinueSignedIn();
        return;
      }
      this.setBusy(true, 'Signing in with Google...');
      try {
        await this.callbacks.onGoogleSignIn();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
        this.setStatus(msg, true);
        this.setBusy(false);
      }
    });

    this.guestBtn.addEventListener('click', () => {
      this.callbacks.onPlayAsGuest();
    });
  }

  public setUser(user: User | null, preview?: SavePreview): void {
    if (!user) {
      this.authBoxEl.innerHTML = '';
      this.authBoxEl.classList.remove('active');
      this.googleBtn.dataset.mode = 'signin';
      this.googleBtn.querySelector('span')!.textContent = 'Sign in with Google';
      this.googleBtn.disabled = !isFirebaseConfigured;
      this.guestBtn.style.display = '';
      return;
    }

    const name = user.displayName || user.email || 'Google Driver';
    const initial = name.charAt(0).toUpperCase();
    const avatar = user.photoURL
      ? `<img class="start-avatar" src="${user.photoURL}" alt="" referrerpolicy="no-referrer" />`
      : `<div class="start-avatar placeholder">${initial}</div>`;

    const summary = preview
      ? `$${preview.cash.toLocaleString()} · ${preview.deliveries} deliveries · ${preview.ownedCount}/3 rigs`
      : 'Cloud save synced';

    this.authBoxEl.classList.add('active');
    this.authBoxEl.innerHTML = `
      ${avatar}
      <div class="start-user-meta">
        <div class="start-user-name">${name}</div>
        <div class="start-user-save">${summary}</div>
      </div>
      <button class="start-signout" id="btn-start-signout" type="button">Sign out</button>
    `;

    this.authBoxEl
      .querySelector('#btn-start-signout')
      ?.addEventListener('click', () => {
        void this.callbacks.onSignOut();
      });

    this.googleBtn.dataset.mode = 'continue';
    this.googleBtn.disabled = false;
    this.googleBtn.querySelector('span')!.textContent = 'Continue Game';
    this.setStatus('Cloud save ready — progress auto-saves to your Google account.');
    this.guestBtn.style.display = 'none';
  }

  public setBusy(busy: boolean, message?: string): void {
    this.googleBtn.disabled = busy || (!isFirebaseConfigured && this.googleBtn.dataset.mode !== 'continue');
    this.guestBtn.disabled = busy;
    if (message) this.setStatus(message, false);
  }

  public setStatus(message: string, isError = false): void {
    this.statusEl.textContent = message;
    this.statusEl.classList.toggle('error', isError);
  }

  public hide(): void {
    this.isOpen = false;
    this.root.classList.add('hidden');
  }

  public show(): void {
    this.isOpen = true;
    this.root.classList.remove('hidden');
    this.setBusy(false);
  }
}
