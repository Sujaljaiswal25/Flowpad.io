import { Spinner } from "@/shared/ui/Spinner";
import styles from "./CanvasLoading.module.css";

/**
 * The canvas page while it loads (U8): the whole viewport in the canvas colour of the current
 * theme (no white flash in dark), a spinner and "Loading canvas…". Used while the page fetches
 * the canvas, while the editor code loads and while the scene is read.
 */
export function CanvasLoading() {
  return (
    <div className={styles.loading}>
      <Spinner size="lg" label={null} />
      <p className={styles.text} role="status">
        Loading canvas…
      </p>
    </div>
  );
}
