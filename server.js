// Coders admin panel — local launcher. Vercel uses api/index.js instead.
import app from './app.js';

const PORT = Number(process.env.PORT || 3460);
app.listen(PORT, () => console.log(`Coders admin listening on :${PORT}`));
