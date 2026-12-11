// A section's pictures as moments. Pictures are in story order; one marked "same moment" is another
// view of the picture before it, so a section can mix a sequence with several views of one moment.
// Returns a list of moments, each a list of one or more pictures.
function momentsOf(pictures) {
  const out = [];
  (pictures || []).forEach((p, i) => {
    if (i > 0 && p.same_moment) out[out.length - 1].push(p);
    else out.push([p]);
  });
  return out;
}

module.exports = { momentsOf };
