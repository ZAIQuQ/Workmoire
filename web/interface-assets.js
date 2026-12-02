import {createWorkspaceSearch} from './workspace-search.js';
window.WorkmoireSearch={create:createWorkspaceSearch};
import {createCatalogueLayout} from './catalogue-layout.js';
window.WorkmoireCatalogue={create:createCatalogueLayout};
import {progressPanel,uploadFile} from './operation-progress.js';
window.WorkmoireProgress={panel:progressPanel,upload:uploadFile};
import {mountEditorToolbar} from './editor-toolbar.js';
window.WorkmoireToolbar={mount:mountEditorToolbar};
import {createDocumentOutline} from './document-outline.js';
window.WorkmoireOutline={create:createDocumentOutline};
import {createPaperDesk} from './paper-desk.js';
window.WorkmoirePaperDesk={create:createPaperDesk};
import {createAutosave,mountSaveControls,mountSyncWarning} from './autosave.js';
window.WorkmoireAutosave={create:createAutosave,mount:mountSaveControls,warning:mountSyncWarning};
import {openAbout,loadVersion} from './about.js';
window.WorkmoireAbout={open:openAbout,load:loadVersion};
import {openShareDialog} from './share-dialog.js';
window.WorkmoireSharing={open:openShareDialog};
import {openPaperImport} from './paper-import.js';
window.WorkmoirePaper={open:openPaperImport};
import {openDocumentTagPicker,openTagLibrary,tagColor,documentTags} from './tag-controls.js';
window.WorkmoireTags={edit:openDocumentTagPicker,open:openTagLibrary,color:tagColor,labels:documentTags};
import {
  createElement, FileText, BookOpen, Network, Search, Keyboard, Menu, Upload,
  Underline, Strikethrough, Highlighter, ListOrdered, AlignLeft, AlignCenter, AlignRight,
  GripVertical, ArrowUp, ArrowDown, Copy, IndentIncrease, IndentDecrease, Subscript, Superscript, Eraser,
  ArrowUpRight, ArrowLeft, Link, Image, Trash2, Clock3, PanelRight,
  Maximize2, Minimize2, PanelTop, Check, Plus, X, Bold, Italic, Code, ListTodo, List, Quote, Sigma,
  Variable, Table2, Omega, Minus, Undo2, Redo2, Pin, ChevronDown, ChevronLeft,
  ChevronRight, Ellipsis, FilePenLine, Lightbulb, Route, ClipboardCheck,
  Columns2, Eye, Download, Hash, NotebookPen, LockKeyhole, ArrowRight, Sun, Moon, Bookmark, Share2, Info, Bug
} from "lucide";

// Named imports keep this bundle limited to the icons actually used by the notebook.
const icons = {
  underline:Underline, strike:Strikethrough, highlight:Highlighter, ordered:ListOrdered,
  "align-left":AlignLeft, "align-center":AlignCenter, "align-right":AlignRight,
  grip:GripVertical, up:ArrowUp, down:ArrowDown, copy:Copy, indent:IndentIncrease, outdent:IndentDecrease,
  subscript:Subscript, superscript:Superscript, clear:Eraser,
  document:FileText, book:BookOpen, relations:Network, search:Search,
  keyboard:Keyboard, menu:Menu, upload:Upload, arrow:ArrowUpRight,
  back:ArrowLeft, link:Link, image:Image, trash:Trash2, clock:Clock3,
  spark:NotebookPen, panel:PanelRight, expand:Maximize2, collapse:Minimize2, toolbar:PanelTop, check:Check,
  plus:Plus, close:X, bold:Bold, italic:Italic, code:Code, task:ListTodo,
  list:List, quote:Quote, formula:Sigma, variable:Variable, table:Table2,
  symbols:Omega, minus:Minus, undo:Undo2, redo:Redo2, pin:Pin,
  chevron:ChevronDown, previous:ChevronLeft, next:ChevronRight,
  more:Ellipsis, write:FilePenLine, idea:Lightbulb, plan:Route,
  review:ClipboardCheck, split:Columns2, read:Eye, download:Download,
  bug:Bug, info:Info, share:Share2, sun:Sun, moon:Moon, bookmark:Bookmark, tag:Hash, notebook:NotebookPen, lock:LockKeyhole, forward:ArrowRight
};
function render(name,extraClass="") {
  return createElement(icons[name]||FileText,{
    class:"icon"+(extraClass?" "+extraClass:""),width:20,height:20,
    "stroke-width":1.75,"aria-hidden":"true",focusable:"false"
  }).outerHTML;
}
window.WorkmoireIcons={render};
document.querySelectorAll("[data-icon]").forEach(node=>{node.innerHTML=render(node.dataset.icon);});
