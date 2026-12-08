import { registerRootComponent } from 'expo';
// The background location task must be defined at module load, before any component renders,
// so Android can wake the app and deliver locations after it was killed.
import './src/tracking.ts';
import App from './src/App.tsx';

registerRootComponent(App);
