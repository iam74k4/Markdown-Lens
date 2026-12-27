# Marketplace公開ガイド

## 公開用の情報

| 項目 | 設定 |
| --- | --- |
| 表示名 | Markdown Lens — WYSIWYG & Review |
| 発行者ID | iam74k4 |
| パッケージ名 | markdown-lens-review |
| 拡張ID | iam74k4.markdown-lens-review |
| リリース対象 | 0.15.1 |
| ライセンス | MIT |
| アイコン | media/icon.png（256 × 256、原稿はicon.svg） |
| リポジトリ | https://github.com/iam74k4/Tool-MarkdownLens |
| 問い合わせ | https://github.com/iam74k4/Tool-MarkdownLens/issues |

掲載本文はREADME.md、更新履歴はCHANGELOG.mdを使用します。表示名は「Markdown Lens — WYSIWYG & Review」、パッケージ名は `markdown-lens-review` です。旧候補 `markdown-review` はMarketplaceで名前の重複により拒否されたため使用しません。Open VSXには公開しません。

0.15.1は、マウスを重ねたときに表と本文がずれる問題、変更の緑の線が表の上下の空きにまで伸びたり、コードブロック・図・数式・HTML・引用・アラートに出なかったりする問題、「次の変更」で長い変更の先頭が隠れる問題、Remote - SSHなどで編集・保存後にMarkdownのタブが残る問題、名前を変えたファイルの未確認の変更が確認済みに見えることがある問題の修正です。表の上の操作ボタンの行も細くしました。

0.15.0は、Previewの上の編集ツールバー（見出し・リスト・表・リンク・画像をボタンで追加し、⋯ から隠せる）、リンク・画像のダイアログ、表の大きさを選ぶマス目、落ち着いた見た目への刷新です。設定 `markdownLens.toolbar`（既定はオン）を追加しました。

0.14.1は、表（列幅と長いセルの折りたたみ）・書式タグ・アラート・コードブロックなどの見やすさの改善と、コードブロックのコードが表示されない問題の修正です。

0.14.0には、編集時の記法保持（折り返し・HTML・frontmatter・アラート・脚注・数式など）、リンク操作とリンク切れの表示、Git連携、テキストエディターでの未確認表示、変更の要約、英語表示、設定とコマンドの追加を含みます。0.14.0は2026-11-11（日本時間）にMarketplaceで公開しました（記録: [evidence/marketplace-0.14.0](../evidence/marketplace-0.14.0/status.json)）。Open VSXは未公開です。パッケージ生成、アップロード受理、一般公開、各エディターでのインストール確認は別々に記録します。

## 版とタグの決まり（全リポジトリ共通）

- 版は `X.Y.Z`。Marketplaceに公開するときだけ上げ、`package.json`・`package-lock.json`・`CHANGELOG.md` の先頭の見出しをそろえます（`scripts/version.sh files` で確認）。
- `develop` を `main` へマージすると、同じ番号のタグ `vX.Y.Z` が1回だけ打たれ、公開されます。連番だけで、打ち直しも付け替えもしません。
- 決まりは `scripts/version.sh`（全リポジトリで同じ中身）が守ります。このリポジトリの設定は `scripts/version.conf` です。0.4〜0.15.0はタグを打たずに公開したため、連番は0.15.0から数えます。

## 配布物の作成

```sh
npm ci
npm run check
npm test
npm run package -- --out markdown-lens-0.15.1.vsix
```

VSIXにはビルド済みコード、PNGアイコン、README、画面例、MITライセンス、依存ライブラリのライセンス表記を含めます。テスト用文書・検証ログ・node_modulesは含めません。パッケージ内容は `npx vsce ls --no-dependencies` で確認できます。

## Visual Studio Marketplaceの初回公開

1. [パブリッシャー管理](https://marketplace.visualstudio.com/manage)へMicrosoftアカウントでログイン。
2. 発行者名・IDを `iam74k4` として登録。作成ボタンは出版契約への同意を兼ねるため、アカウント所有者が契約を確認してから実行します。
3. 発行者の管理画面から「New extension」→「Visual Studio Code」を選択。
4. `markdown-lens-0.15.1.vsix` をアップロードし、名称、発行者、アイコン、README、ライセンスを確認して公開。
5. 処理完了後に掲載ページを確認し、VS Codeで `@id:iam74k4.markdown-lens-review` を検索してインストール。

手動アップロードの場合、チャットにPATを渡す必要はありません。管理画面上の検証エラーがあれば修正したVSIXを作り直します。

## Cursorでの利用

Open VSXには公開しません。Cursorでは、READMEの手順どおりVSIXからインストールします。

## 公開後の確認

- VS Code（Marketplaceから）とCursor（VSIXから）で、発行者が `iam74k4`、表示名が「Markdown Lens — WYSIWYG & Review」、バージョンが0.15.1であること。
- Markdown LensのコマンドでPreviewを開き、Markdownソースの表示・編集・保存ができること。
- 変更マーカー、確認／復元、表・画像・Mermaidが動作すること。
- アイコン、READMEの画像・リンク、ライセンス・問い合わせ先がストア上でも表示されること。
- READMEの「未公開」を実際の掲載URLに置き換えること。掲載前に公開済みと記載しないこと。

旧ローカル版からの切り替えは [移行案内](guide.md#ローカル版からの移行) を参照してください。

## 更新の自動化

`develop` から `main` へのプルリクエストをマージすると、`.github/workflows/auto-release.yml` が版のタグを打ち、公開用の `.github/workflows/publish.yml` を `main` から始めます。最初に、タグが連番か、`main` にあるか、`package.json` とCHANGELOGに合うかを確かめ、違えば何も公開せずに止まります。型チェック・単体テスト・ビルドの後にVSIXを作り（SHA-256をログに記録）、そのVSIXをMarketplaceへ送り、同じVSIXを付けたGitHub Releaseを作ります。Open VSXには公開しません。

### 初回だけ必要な設定

**1. GitHubの環境（公開前の承認）**

1. [Settings → Environments](https://github.com/iam74k4/Tool-MarkdownLens/settings/environments) で **New environment** を選び、`marketplace` を作ります。
2. **Required reviewers** に自分（`iam74k4`）を追加し、**Deployment branches and tags** で**ブランチの `main`** だけを許可します（タグは作業ブランチのコミットにも打てるので、足しません）。公開のたびに承認が必要になります。
   - [Rulesets](https://github.com/iam74k4/Tool-MarkdownLens/settings/rules) で `v*` のタグの付け替えと削除を禁止します。作成は禁止しません（`auto-release.yml` が打てなくなるため）。
   - 状況（2026-11-11）: 環境 `marketplace` は初回の公開実行で自動作成されました。承認者は未設定です。

**2. Visual Studio Marketplace（Trusted Publishing、PATは不要）**

1. [発行者の管理画面](https://marketplace.visualstudio.com/manage/publishers/iam74k4) で、Trusted Publishing（信頼された公開）のポリシーを追加します。
2. 値は、GitHubの所有者 `iam74k4`、リポジトリ `Tool-MarkdownLens`、ワークフロー `publish.yml`、環境 `marketplace` です（環境を指定する欄がある場合）。
3. ワークフローは `npx vsce publish --oidc --packagePath <VSIX>` を実行します。GitHubのOIDCトークン（audience `marketplace.visualstudio.com`）を最長15分有効な公開用トークンに交換し、PATへの切り替えはしません。必要な権限 `id-token: write` は公開ジョブだけに付けています。
4. 状況（2026-11-11）: ポリシーは登録済みで、0.14.0の公開に使いました。ポリシー登録前の最初の実行は401（`The token could not be exchanged for the specified publisher`）で失敗し、何も公開されませんでした。

### 公開の実行

1. `develop` から `main` へのプルリクエストを「Create a merge commit」でマージします。出る版は、プルリクエストの `version` のチェックに表示されます。[Actions → Publish](https://github.com/iam74k4/Tool-MarkdownLens/actions/workflows/publish.yml) が動き始めます。
2. 検証とVSIXの作成が終わると、Marketplaceへ公開されます。環境 `marketplace` に承認者を設定していれば、承認してから公開されます。
   - 状況（2026-12-09）: 0.15.0をMarketplaceに公開しました。同じ実行でOpen VSXのジョブは `OVSX_PAT` が未設定のため失敗し、Open VSXには何も公開されていません。これを受けて、Open VSXへの公開をワークフローから外しました。
3. 公開後は「公開後の確認」を実施し、記録を更新します。`develop` の `package.json` とCHANGELOGの版を次に上げておきます。
4. 途中で失敗したときは、タグを打ち直さず、失敗した実行をやり直します（Re-run failed jobs）。中身を直すときは、版を1つ上げて新しいタグで出します。

公式資料: [VS Code公開手順](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)、[拡張マニフェスト](https://code.visualstudio.com/api/references/extension-manifest)、[Cursorの拡張配布](https://cursor.com/help/customization/extensions)。
