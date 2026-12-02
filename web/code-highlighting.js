import {Plugin, PluginKey} from '@tiptap/pm/state';
import {Decoration, DecorationSet} from '@tiptap/pm/view';

const highlightKey = new PluginKey('workmoireCodeHighlighting');
const highlightDelay = 160;

function tokenSpans(tree) {
 const spans = [];
 let offset = 0;
 function visit(node, inherited = []) {
  const classes = inherited.concat(node.properties?.className || []);
  if (node.children) {
   for (const child of node.children) visit(child, classes);
  } else if (typeof node.value === 'string') {
   const end = offset + node.value.length;
   if (classes.length && end > offset) spans.push({from: offset, to: end, classes: classes.join(' ')});
   offset = end;
  }
 }
 visit(tree);
 return spans;
}

export function codeHighlighting(lowlight, diagnostics) {
 const cached = new WeakMap();

 function decorationsFor(doc) {
  const decorations = [];
  doc.descendants((node, pos) => {
   if (node.type.name !== 'codeBlock') return;
   let spans = cached.get(node);
   if (!spans) {
    const language = node.attrs.language;
    const tree = language && lowlight.registered(language)
     ? lowlight.highlight(language, node.textContent)
     : lowlight.highlightAuto(node.textContent);
    spans = tokenSpans(tree);
    cached.set(node, spans);
    diagnostics.blocks++;
   }
   for (const span of spans) {
    decorations.push(Decoration.inline(pos + 1 + span.from, pos + 1 + span.to, {class: span.classes}));
   }
   return false;
  });
  diagnostics.runs++;
  return DecorationSet.create(doc, decorations);
 }

 return new Plugin({
  key: highlightKey,
  state: {
   init: () => ({decorations: DecorationSet.empty, pending: true}),
   apply(transaction, previous, oldState) {
    const highlighted = transaction.getMeta(highlightKey);
    if (highlighted?.doc === transaction.doc) return {decorations: highlighted.decorations, pending: false};
    if (transaction.doc === oldState.doc) return previous;
    return {decorations: previous.decorations.map(transaction.mapping, transaction.doc), pending: true};
   },
  },
  props: {decorations: state => highlightKey.getState(state).decorations},
  view(view) {
   let timer = null, destroyed = false;
   function paint() {
    timer = null;
    if (destroyed || !highlightKey.getState(view.state).pending) return;
    // Chrome owns the composing text range until the IME commits or cancels it.
    if (view.composing) {schedule(); return;}
    const doc = view.state.doc;
    const decorations = decorationsFor(doc);
    view.dispatch(view.state.tr.setMeta(highlightKey, {doc, decorations}).setMeta('addToHistory', false));
   }
   function schedule() {
    clearTimeout(timer);
    timer = setTimeout(paint, highlightDelay);
   }
   schedule();
   return {
    update(current, previous) {
     if (current.state.doc !== previous.doc && highlightKey.getState(current.state).pending) schedule();
    },
    destroy() {destroyed = true; clearTimeout(timer);},
   };
  },
 });
}
