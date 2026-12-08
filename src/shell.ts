import { icon } from './icons';
import { colorToolbar } from './color-toolbar';
import { t, currentLocale } from './i18n';

/** The webview document. Pure, so browser tests can load the exact markup VS Code shows. */
export function shellHtml({ cspSource, nonce, css, editorCss, script }: { cspSource: string; nonce: string; css: string; editorCss: string; script: string }): string {
  const tool = (id: string, name: Parameters<typeof icon>[0], label: string, tooltip = label, extra = '') => `<button id="${id}" class="icon-button has-tooltip" aria-label="${label}" data-tooltip="${tooltip}"${extra}>${icon(name)}</button>`;
  const format = (name: string, svg: Parameters<typeof icon>[0], label: string, extra = '') => `<button data-format="${name}" aria-label="${label}" title="${label}"${extra}>${icon(svg)}</button>`;
  return `<!doctype html><html lang="${currentLocale()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${cspSource}; font-src ${cspSource};"><link rel="stylesheet" href="${editorCss}"><link rel="stylesheet" href="${css}"><title>Markdown Lens</title></head><body>
  <header class="toolbar"><div class="identity"><span id="filename">Markdown Lens</span></div><div class="view-controls"><button id="simple-editing" class="simple-switch" aria-pressed="false" title="${t('見出し・リスト・表などをボタンで追加するツールバーを表示')}"><span class="switch-track" aria-hidden="true"></span><span class="simple-switch-label">${t('かんたん編集')}</span></button><div class="mode-switch" role="group" aria-label="${t('表示')}"><button id="mode-edit" aria-pressed="false" title="${t('プレビューで編集')}">Preview</button><button id="toggle-source" aria-label="Markdown" title="${t('Markdownソースを表示')}" aria-pressed="false">MD</button></div><button id="more-tools" class="icon-button" aria-label="${t('その他の操作')}" title="${t('その他の操作')}" aria-expanded="false" aria-controls="tools-panel">${icon('more')}</button></div>${simpleToolbar()}</header>
  <section id="tools-panel" class="tools-panel" aria-label="${t('その他の操作')}" hidden><div class="tools-heading">${t('編集と挿入')}</div><button id="show-formatting" class="menu-action" title="${t('書式（Alt+F10）')}">${t('文字の書式')} <span>Alt+F10</span></button><div id="insert-tools" class="insert-tools"></div><div class="tools-heading">${t('表示とレビュー')}</div><div id="document-tools"></div></section>
<div class="actions" id="review-actions" aria-label="${t('変更の確認')}" hidden><span id="counter" role="status" aria-live="polite">${t('読み込み中')}</span><div id="change-navigation" class="navigation" aria-label="${t('未確認の変更へ移動')}"><button id="previous" class="icon-button" aria-label="${t('前の変更')}" title="${t('前の変更（Alt+↑）')}" disabled>${icon('up')}</button><span id="position" aria-hidden="true"></span><button id="next" class="icon-button" aria-label="${t('次の変更')}" title="${t('次の変更（Alt+↓）')}" disabled>${icon('down')}</button></div><button id="reviewed" class="review-all has-tooltip" data-tooltip="${t('すべて確認済みにする')}" aria-label="${t('すべて確認済みにする')}" disabled>${icon('checkAll')}<span>${t('すべて確認')}</span></button></div>
  <div id="formatting" class="formatting" role="toolbar" aria-label="${t('書式')}" hidden>
    <select id="block-type" aria-label="${t('段落の種類')}"><option value="paragraph">${t('本文')}</option>${[1, 2, 3, 4, 5, 6].map(n => `<option value="h${n}">${headingName(n)}</option>`).join('')}<option value="code">${t('コードブロック')}</option></select>
    <button data-format="bold" aria-label="${t('太字')}" aria-pressed="false" title="${t('太字（⌘/Ctrl+B）')}"><strong>B</strong></button><button data-format="italic" aria-label="${t('斜体')}" title="${t('斜体')}" aria-pressed="false"><em>I</em></button>${colorToolbar()}${format('link', 'link', t('リンク'))}${format('bullet', 'bullet', t('箇条書き'))}${format('number', 'number', t('番号付きリスト'))}${format('inlineCode', 'code', t('コード（文中）'), ' aria-pressed="false"')}
    ${format('task', 'checklist', t('チェックリスト'))}<button data-format="strike" aria-label="${t('取り消し線')}" title="${t('取り消し線')}"><s>S</s></button>${format('quote', 'quote', t('引用'))}${format('rule', 'rule', t('区切り線'))}${format('image', 'image', t('画像を挿入'))}${format('mermaid', 'diagram', t('図（Mermaid）を挿入'))}${format('math', 'sigma', t('数式を挿入'))}${format('footnote', 'footnote', t('脚注を挿入'))}${format('frontmatter', 'meta', t('文書情報（メタデータ）を編集'))}
    <button id="editor-wide" aria-label="${t('編集領域を広く表示')}" aria-pressed="false" title="${t('編集領域を広く表示')}">${icon('expand')}</button><select id="table-action" aria-label="${t('表の操作')}"><option value="">${t('表')}</option><option value="table">${t('表を挿入')}</option><option value="addRowBefore">${t('上に行を追加')}</option><option value="addColumnBefore">${t('左に列を追加')}</option><option value="alignLeft">${t('左揃え')}</option><option value="alignCenter">${t('中央揃え')}</option><option value="alignRight">${t('右揃え')}</option><option value="addRow">${t('下に行を追加')}</option><option value="addColumn">${t('右に列を追加')}</option><option value="deleteRow">${t('行を削除')}</option><option value="deleteColumn">${t('列を削除')}</option><option value="deleteTable">${t('表を削除')}</option></select>
    <button id="close-formatting" aria-label="${t('書式を閉じる')}" title="${t('書式を閉じる')}">${icon('close')}</button>${format('undo', 'undo', t('編集を元に戻す'))}${format('redo', 'redo', t('編集をやり直す'))}
  </div>
  ${linkDialog()}
  ${imageDialog()}
  <form id="raw-form" class="link-form" hidden><label for="raw-source">Markdown</label><input id="raw-source" type="text" autocomplete="off" spellcheck="false" aria-describedby="raw-hint"><button type="submit">${t('適用')}</button><button type="button" id="raw-cancel">${t('キャンセル')}</button><small id="raw-hint">${t('数式・HTML・脚注などのMarkdownを直接編集します。空にすると削除します。')}</small></form>
  <div class="review-tools">${tool('toggle-find', 'search', t('本文を検索・置換'), t('検索・置換（⌘/Ctrl+F）'), ' aria-pressed="false"')}${tool('toggle-outline', 'outline', t('見出しナビゲーション'), t('目次'), ' aria-pressed="false"')}${tool('fold-all', 'fold', t('見出しをすべて折りたたむ'))}${tool('unfold-all', 'unfold', t('見出しをすべて展開'))}${tool('changes-only', 'filter', t('変更箇所だけ表示'), t('変更箇所だけ表示'), ' aria-pressed="false"')}${tool('snapshot', 'camera', t('スナップショットを保存'), t('現在の状態を保存'))}${tool('snapshots', 'history', t('スナップショット・Gitと比較'), t('スナップショット・Gitと比較'))}${tool('text-diff', 'textDiff', t('テキストの差分を開く'), t('VS Codeの差分エディターで開く'), ' data-host-command="textDiff"')}${tool('reset-baseline', 'reset', t('比較元をリセット'), t('確認済みの内容をGitや現在の内容にする'), ' data-host-command="resetBaseline"')}${tool('export-summary', 'export', t('変更の要約を書き出す'), t('未確認の変更をMarkdownの一覧にする'), ' data-host-command="exportSummary"')}</div><div class="subbar"><span id="baseline">${t('比較元を読み込んでいます…')}</span><span id="link-status" class="link-status" hidden></span><div class="legend" id="legend"><span class="legend-add">＋ ${t('追加')}</span><span class="legend-remove">− ${t('削除')}</span></div></div>
  <section id="find-panel" class="find-panel" aria-label="${t('本文の検索と置換')}" hidden><div class="find-row"><input id="find-query" type="search" aria-label="${t('検索する文字')}" placeholder="${t('本文を検索')}" maxlength="1000"><span id="find-count" role="status"></span><button id="find-previous" aria-label="${t('前の検索結果')}">${icon('up')}</button><button id="find-next" aria-label="${t('次の検索結果')}">${icon('down')}</button><button id="find-close" aria-label="${t('検索を閉じる')}">${icon('close')}</button></div><div class="find-row"><input id="replace-text" aria-label="${t('置換する文字')}" placeholder="${t('置換する文字')}" maxlength="10000"><button id="replace-one">${t('置換')}</button><button id="replace-all">${t('すべて置換')}</button></div><div class="find-options"><label><input id="find-case" type="checkbox">${t('大文字・小文字を区別')}</label><label><input id="find-changes" type="checkbox">${t('変更箇所だけ')}</label><span>${t('本文の文字を検索 · 置換後は保存で反映')}</span></div></section>
  <nav id="outline-panel" class="outline-panel" aria-label="${t('見出しナビゲーション')}" hidden><div class="outline-heading"><strong>${t('目次')}</strong><button id="outline-close" aria-label="${t('目次を閉じる')}">${icon('close')}</button></div><div id="outline-items"></div></nav>
  <div id="feedback" class="feedback" role="status" aria-live="polite" hidden><span id="feedback-text"></span><button id="undo-review" class="text-button" hidden>${t('取り消す')}</button></div>
  <div id="conflict" class="conflict" role="alert" hidden><strong>${t('編集中にファイルが更新されました。')}</strong><p>${t('自分の下書きは保持しています。先に別のタブへ退避できます。')}</p><button id="export-draft">${t('下書きを別タブに開く')}</button><button id="discard-draft">${t('下書きを破棄して最新を読み込む')}</button></div>
  <div id="empty" class="empty-state" tabindex="-1" hidden><span class="empty-check" aria-hidden="true">${icon('check')}</span><div><strong>${t('未確認の変更はありません')}</strong><p>${t('AIや手動で編集すると、ここに差分が表示されます。')}</p></div></div>
  <div id="workspace" class="review-workspace"><div class="reading-pane">
  <main id="editor" class="document rich-document" aria-label="${t('差分を見ながらMarkdownを編集')}" hidden></main></div>
  <aside id="source-pane" hidden aria-label="${t('Markdownソース')}"><div class="source-heading"><select id="source-version" aria-label="${t('ソースの種類')}"><option value="current">${t('現在のMarkdown · 編集可')}</option><option value="confirmed">${t('確認済みのMarkdown · 読み取り専用')}</option><option value="comparison">${t('比較元のMarkdown · 読み取り専用')}</option></select><button id="close-source" aria-label="${t('ソースを閉じる')}">${icon('close')}</button></div><textarea id="source-text" aria-label="${t('Markdownソース')}" spellcheck="false"></textarea><p id="source-hint">${t('本文と同じ下書きを編集します。')}</p></aside></div>
  <footer><span>Markdown Lens <span class="footer-dot">·</span> ${t('ローカルで比較')}</span><span id="save-state">${t('保存済み')}</span><button id="save" class="text-button" hidden>${icon('save')}<span>${t('保存')}</span></button></footer>
  <script nonce="${nonce}" src="${script}"></script></body></html>`;
}

/** 見出し 1–3 by how they look; deeper levels keep their number. */
export const headingName = (level: number) => level === 1 ? t('大見出し') : level === 2 ? t('中見出し') : level === 3 ? t('小見出し') : t('見出し {0}', level);

/** The Easy edit toolbar: labeled buttons that run the same commands as the selection toolbar. */
function simpleToolbar(): string {
  const tool = (format: string, content: string, label: string, tooltip = label, extra = '') => `<button type="button" class="simple-tool" data-format="${format}" title="${tooltip}"${extra}>${content}<span>${label}</span></button>`;
  const glyph = (text: string, tag: string) => `<${tag} class="simple-glyph" aria-hidden="true">${text}</${tag}>`;
  const blocks: [string, string][] = [['h1', headingName(1)], ['h2', headingName(2)], ['h3', headingName(3)], ['paragraph', t('本文')], ['code', t('コードブロック')]];
  const cells = Array.from({ length: 6 }, (_, r) => Array.from({ length: 8 }, (_, c) =>
    `<button type="button" tabindex="-1" data-rows="${r + 1}" data-columns="${c + 1}" aria-label="${t('{0}列 × {1}行の表を挿入', c + 1, r + 1)}"></button>`).join('')).join('');
  return `<div id="simple-toolbar" class="simple-toolbar" role="toolbar" aria-label="${t('かんたん編集ツールバー')}" hidden>
    <div class="simple-block"><button type="button" id="simple-block" class="simple-block-button" aria-haspopup="menu" aria-expanded="false" aria-controls="simple-block-menu"><span class="simple-caption">${t('文字の種類')}</span><span class="simple-block-value"><span id="simple-block-label">${t('本文')}</span>${icon('down')}</span></button>
      <div id="simple-block-menu" class="simple-menu" role="menu" aria-label="${t('文字の種類')}" hidden>${blocks.map(([value, label]) => `<button type="button" role="menuitemradio" aria-checked="false" tabindex="-1" data-block="${value}" class="block-${value}"><span>${label}</span>${icon('check')}</button>`).join('')}</div></div>
    <span class="simple-sep" aria-hidden="true"></span>
    <div class="simple-group" role="group" aria-label="${t('文字の書式')}">${tool('bold', glyph('B', 'strong'), t('太字'), t('太字（⌘/Ctrl+B）'), ' aria-pressed="false"')}${tool('italic', glyph('I', 'em'), t('斜体'), t('斜体（⌘/Ctrl+I）'), ' aria-pressed="false"')}</div>
    <span class="simple-sep" aria-hidden="true"></span>
    <div class="simple-group" role="group" aria-label="${t('リスト')}">${tool('bullet', icon('bullet'), t('箇条書き'))}${tool('number', icon('number'), t('番号付き'), t('番号付きリスト'))}${tool('task', icon('checklist'), t('チェック'), t('チェックリスト'))}</div>
    <span class="simple-sep" aria-hidden="true"></span>
    <div class="simple-group" role="group" aria-label="${t('挿入')}"><button type="button" id="simple-table" class="simple-tool" aria-haspopup="dialog" aria-expanded="false" aria-controls="table-picker" title="${t('表を挿入')}">${icon('table')}<span>${t('表')}</span></button>${tool('image', icon('image'), t('画像'), t('画像を挿入'))}${tool('link', icon('link'), t('リンク'), t('リンクを追加'))}${tool('quote', icon('quote'), t('引用'))}${tool('rule', icon('rule'), t('区切り線'))}</div>
    <span class="simple-sep" aria-hidden="true"></span>
    <div class="simple-group" role="group" aria-label="${t('編集の取り消し')}">${tool('undo', icon('undo'), t('元に戻す'), t('元に戻す（⌘/Ctrl+Z）'))}${tool('redo', icon('redo'), t('やり直す'))}</div>
    <div id="table-picker" class="table-picker" role="dialog" aria-label="${t('表の大きさを選ぶ')}" hidden><div class="table-picker-grid">${cells}</div><div id="table-picker-size" class="table-picker-size" aria-hidden="true"></div><p class="table-picker-help">${t('1行目は見出しの行になります。')}</p></div>
  </div>`;
}

function linkDialog(): string {
  const kind = (value: string, label: string, checked = false) => `<label><input type="radio" name="link-kind" value="${value}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
  return `<dialog id="link-dialog" class="insert-dialog" aria-labelledby="link-title"><form id="link-form" method="dialog" novalidate>
    <h2 id="link-title">${t('リンクを追加')}</h2>
    <label for="link-text">${t('表示する文字')}</label><input id="link-text" type="text" autocomplete="off" aria-describedby="link-text-help"><small id="link-text-help" class="dialog-help" hidden>${t('複数の段落にまたがる選択では、文字はそのままでリンクだけを付けます。')}</small>
    <fieldset class="segmented"><legend>${t('リンク先')}</legend>${kind('web', t('Webページ'), true)}${kind('heading', t('この文書の見出し'))}${kind('file', t('ほかのファイル'))}</fieldset>
    <div id="link-panel-web" class="link-panel"><label for="link-url">${t('アドレス（URL）')}</label><input id="link-url" type="text" placeholder="https://example.com" autocomplete="off" spellcheck="false"><small class="dialog-help">${t('ブラウザーのアドレス欄からコピーして貼り付けます。')}</small></div>
    <div id="link-panel-heading" class="link-panel" hidden><div id="link-headings" class="choice-list" role="radiogroup" aria-label="${t('この文書の見出し')}"></div><p id="link-headings-empty" class="dialog-help" hidden>${t('見出しがありません。')}</p></div>
    <div id="link-panel-file" class="link-panel" hidden><input id="link-file-filter" type="search" placeholder="${t('ファイル名で探す')}" aria-label="${t('ファイル名で探す')}" autocomplete="off"><div id="link-files" class="choice-list" role="radiogroup" aria-label="${t('ほかのファイル')}"></div><p id="link-files-status" class="dialog-help" role="status"></p></div>
    <p id="link-preview" class="dialog-preview"></p>
    <p id="link-error" class="dialog-error" role="alert" hidden></p>
    <div class="dialog-actions"><button type="button" id="link-remove" hidden>${t('リンクを外す')}</button><button type="button" id="link-cancel">${t('キャンセル')}</button><button type="submit" id="link-apply" class="primary">${t('追加する')}</button></div>
  </form></dialog>`;
}

function imageDialog(): string {
  return `<dialog id="image-dialog" class="insert-dialog" aria-labelledby="image-title"><form id="image-form" method="dialog" novalidate>
    <h2 id="image-title">${t('画像を挿入')}</h2>
    <div id="image-drop" class="image-drop">${icon('image')}<span>${t('ここに画像をドロップ')}</span><button type="button" id="image-choose">${t('ファイルを選ぶ…')}</button><small class="dialog-help">${t('コピーした画像は ⌘V / Ctrl+V で貼り付けられます。')}</small></div>
    <label for="image-src">${t('画像のパスまたはURL')}</label><input id="image-src" type="text" placeholder="./images/design.png" autocomplete="off" spellcheck="false">
    <label for="image-alt">${t('画像の説明')}</label><input id="image-alt" type="text" placeholder="${t('例：ログイン画面のスクリーンショット')}" autocomplete="off" aria-describedby="image-alt-help"><small id="image-alt-help" class="dialog-help">${t('画像を表示できないときや、読み上げで使われます。')}</small>
    <p id="image-status" class="dialog-help" role="status"></p>
    <div class="dialog-actions"><button type="button" id="image-cancel">${t('キャンセル')}</button><button type="submit" id="image-apply" class="primary">${t('挿入')}</button></div>
  </form></dialog>`;
}
