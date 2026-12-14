import React, { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import ImageStudio from './ImageStudio';

/**
 * Runs the Image Studio over a batch of picked photos, one after another.
 *
 *   const { pickWithStudio, studioNode } = useStudioQueue();
 *   const files = await pickWithStudio(pickedFiles); // edited files, in order
 *   ...render {studioNode} anywhere in the component.
 *
 * "Tumia picha hii" / "Tumia na inayofuata" keep the edited photo and move on.
 * "Tumia picha hii" on the last photo, or "Ghairi" / × on any photo, keeps that
 * photo as it was picked and moves on; "Tumia picha hii" on a photo that is not
 * the last also finishes, and the rest are kept as picked.
 * The promise resolves with the files to upload (never with fewer than were picked).
 */
export function useStudioQueue() {
  const [queue, setQueue] = useState(null);

  const pickWithStudio = useCallback((files) => new Promise((resolve) => {
    if (!files.length) { resolve([]); return; }
    const items = files.map((file) => ({ file, preview: URL.createObjectURL(file) }));
    setQueue({ items, index: 0, done: [], resolve });
  }), []);

  const finish = (current, done) => {
    current.items.forEach((item) => URL.revokeObjectURL(item.preview));
    setQueue(null);
    current.resolve(done);
  };

  // Keeps the current photo as `file` and moves on. `finishNow` ends the batch and keeps the rest as picked.
  const advance = (file, finishNow = false) => {
    if (!queue) return;
    const done = [...queue.done, file];
    const index = queue.index + 1;
    if (finishNow || index >= queue.items.length) {
      const rest = queue.items.slice(index).map((item) => item.file);
      finish(queue, [...done, ...rest]);
      return;
    }
    setQueue({ ...queue, index, done });
  };

  const studioNode = queue && queue.index < queue.items.length
    ? createPortal(
      <ImageStudio
        key={queue.index}
        photo={queue.items[queue.index]}
        position={{ index: queue.index, total: queue.items.length }}
        hasNext={queue.index < queue.items.length - 1}
        onClose={() => advance(queue.items[queue.index].file)}
        onSave={(edited, { next } = {}) => advance(edited.file, !next && queue.index < queue.items.length - 1)}
      />,
      document.body,
    )
    : null;

  return { pickWithStudio, studioNode };
}
