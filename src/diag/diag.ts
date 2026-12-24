import '../ui/tokens.css';
import '../ui/glass.css';
import './diag.css';
import './diag-page.css';
import { renderDiagnostics } from './checks';

// The standalone device checklist page, /lekka/diag.html (docs/verification.md).
// Kept apart from the app so it still opens when the app itself cannot start;
// the app shows the same checks under Settings › Device Diagnostics.

const root = document.getElementById('diag');
if (!root) throw new Error('Missing #diag');
renderDiagnostics(root);
