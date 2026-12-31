// IRIS 5 ends a line at every full stop, so "E. coli" comes back as two lines: "… E." and "coli …".
// This joins them. The joined line keeps the id of its longest part, so a correction lands there.
export function joinInitials(segments) {
  const lines = [];
  let longest = 0;
  for (const { id, start, end, text } of segments) {
    const last = lines.at(-1);
    if (last && /(^|\s)[A-Z]\.$/.test(last.text)) {
      last.text += ` ${text}`;
      last.end = end;
      if (text.length > longest) Object.assign(last, { id });
      longest = Math.max(longest, text.length);
    } else {
      lines.push({ id, start, end, text });
      longest = text.length;
    }
  }
  return lines;
}

/** Applies our own check of the lines: wrong ones are left out, a few are corrected and marked as edited. */
export function applyEdits(library, edits) {
  return {
    ...library,
    videos: library.videos.map((video) => ({
      ...video,
      // The page says where a line is missing, so nobody reads an old line over new signing.
      gaps: video.segments.filter((s) => edits.hide[s.id]).map(({ start, end }) => ({ start, end })),
      segments: video.segments
        .filter((s) => !edits.hide[s.id])
        .map((s) => (edits.text[s.id] ? { ...s, text: edits.text[s.id], edited: true } : s)),
    })),
  };
}
