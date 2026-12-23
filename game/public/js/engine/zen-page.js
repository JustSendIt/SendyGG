// The zen score on a page with no game loop of its own (the realm's hub, the sea):
//   <script type="module" src="/js/engine/zen-page.js?mood=sea"></script>
import { Zen } from "./zen.js";

Zen.play(new URL(import.meta.url).searchParams.get("mood") || "garden", { intensity: 0.1 });
