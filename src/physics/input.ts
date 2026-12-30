export interface ControlState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steerTarget: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface InputCallbacks {
  onCycleDriveMode: () => void;
  onToggleDiffLock: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onToggleAutoTransmission: () => void;
  onRecoverVehicle: () => void;
  onReturnToHq: () => void;
  onOpenDepot: () => void;
  onOpenGarage: () => void;
  onCycleCameraPreset: () => void;
  onRecenterCamera: () => void;
  onToggleAudioMute: () => void;
  onToggleHeadlights: () => void;
  onToggleMap: () => void;
}

export class InputController {
  private readonly keys = new Set<string>();
  public readonly state: ControlState = {
    throttle: 0,
    brake: 0,
    steerTarget: 0,
    handbrake: false,
  };

  private readonly callbacks: InputCallbacks;

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Ignore shortcuts if typing into an input field
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }

    const code = e.code;
    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    const firstPress = !this.keys.has(code);
    this.keys.add(code);

    if (!firstPress) return;

    switch (code) {
      case 'Space':
        this.state.handbrake = !this.state.handbrake;
        break;
      case 'KeyF':
        this.callbacks.onCycleDriveMode();
        break;
      case 'KeyL':
        this.callbacks.onToggleDiffLock();
        break;
      case 'KeyE':
        this.callbacks.onShiftUp();
        break;
      case 'KeyQ':
        this.callbacks.onShiftDown();
        break;
      case 'KeyG':
        this.callbacks.onToggleAutoTransmission();
        break;
      case 'KeyR':
        this.callbacks.onRecoverVehicle();
        break;
      case 'KeyT':
        this.callbacks.onReturnToHq();
        break;
      case 'KeyO':
        this.callbacks.onOpenDepot();
        break;
      case 'KeyB':
        this.callbacks.onOpenGarage();
        break;
      case 'KeyC':
        this.callbacks.onCycleCameraPreset();
        break;
      case 'KeyV':
        this.callbacks.onRecenterCamera();
        break;
      case 'KeyM':
        this.callbacks.onToggleAudioMute();
        break;
      case 'KeyH':
        this.callbacks.onToggleHeadlights();
        break;
      case 'Tab':
        this.callbacks.onToggleMap();
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  public toggleHandbrake(): void {
    this.state.handbrake = !this.state.handbrake;
  }

  public update(dt: number): void {
    const accelPressed = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const brakePressed = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const leftPressed = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const rightPressed = this.keys.has('KeyD') || this.keys.has('ArrowRight');

    // Smooth pedal ramp for finer low-speed offroad throttle control
    const pedalRate = 5.5;
    this.state.throttle = accelPressed
      ? Math.min(1, this.state.throttle + dt * pedalRate)
      : Math.max(0, this.state.throttle - dt * 8.0);

    this.state.brake = brakePressed
      ? Math.min(1, this.state.brake + dt * pedalRate)
      : Math.max(0, this.state.brake - dt * 8.0);

    const rawSteer = (leftPressed ? 1 : 0) - (rightPressed ? 1 : 0);
    this.state.steerTarget = rawSteer;
  }
}
