import './styles.css';

import { configureOrt } from './app/config.js';
import { clearResultsForNewSource, setStatus, updateRunButtonLabel } from './app/ui.js';
import { initNavigation } from './app/navigation.js';
import { initModelEvents } from './app/model.js';
import { initSourceEvents, initControlEvents, resetCameraButtons } from './app/live.js';

configureOrt();

initNavigation();
initModelEvents();
initSourceEvents();
initControlEvents();

resetCameraButtons();
updateRunButtonLabel();
clearResultsForNewSource('Noch keine Analyse ausgeführt.');
setStatus('Bereit.');
