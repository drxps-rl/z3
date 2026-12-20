import { exposeEphaptic } from '@ephaptic/server/electron/preload';
import { contextBridge, ipcRenderer } from 'electron';

exposeEphaptic();

// Ephaptic is renderer -> main only. MPRIS commands (play/pause/next/seek…)
// and AirPlay helper events originate in the main process, so expose minimal
// listeners for them.
contextBridge.exposeInMainWorld('__zeta', {
	onMediaCommand: (callback: (command: unknown) => void) => {
		const listener = (_event: unknown, command: unknown) => callback(command);
		ipcRenderer.on('zeta:media-command', listener);
		return () => ipcRenderer.removeListener('zeta:media-command', listener);
	},
	onAirPlay: (callback: (event: unknown) => void) => {
		const listener = (_event: unknown, payload: unknown) => callback(payload);
		ipcRenderer.on('zeta:airplay', listener);
		return () => ipcRenderer.removeListener('zeta:airplay', listener);
	},
});
