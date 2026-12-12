import { registerRootComponent } from 'expo';
// The background location task must be defined at module load, before any component renders,
// so Android can wake the app and deliver locations after it was killed.
// The token source too: the background task needs it without a screen.
import './src/auth.ts';
import './src/tracking.ts';
import App from './src/App.tsx';

registerRootComponent(App);
