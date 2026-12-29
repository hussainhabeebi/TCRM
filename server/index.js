import { app } from './app.js';
import { firstAdmin, reminders, outbox, erpPull, think } from './jobs.js';

firstAdmin();
const every = (ms, fn) => { fn(); setInterval(fn, ms).unref(); };
every(60_000, reminders); every(60_000, think); every(5_000, outbox); every(15 * 60_000, erpPull);

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Talenmark One is running on http://localhost:${port}`));
