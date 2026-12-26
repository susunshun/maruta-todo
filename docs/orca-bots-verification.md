# Orca bots対応の検証結果

検証日: 2026-12-26、Apple Silicon Mac、ローカルにインストールされたOrcaを使用。

## 変更

- Petsを公式 `bot list` / `bot chats` / `bot work list` / `agent list` と `bot chats open --focus` に接続。Botチャットと委任中作業を監視し、既存の犬の表示・アニメーション・常駐・表示切替を維持。
- Orca内部SQLiteによる未読取得と非公開RuntimeClientによるナビゲーションを削除。新着返信はPets内のハッシュによる確認状態として保存。
- 秘書相談のUI、IPC、自動起動・代理送信、専用ロジックと評価・テストを削除。旧データは削除せず保持。
- Orcaセッション一覧を独立画面に分離。⌘2、ワークツリー別／セッション別、結果の既読、関連Todo、Orcaで開く操作を維持。
- TodoのCodex相談、依頼書の洗練、紐付け・共有・バックアップを維持。READMEと連携仕様を更新。

## 成功した検証

- Nodeの自動テスト: **235件成功、失敗0件**。既存のOrca操作、タスク、共有・インポート・バックアップの検証を含む。
- Swiftモデル検証: Bot応答のデコード、通常セッションとの分離、作業中・一時停止・状態不明、閉じたチャット除外、新着返信・確認済み・更新、委任中作業のローカル限定を確認。
- Swift実接続検証: インストール済みOrcaから**1件のBotチャットと委任中作業「作業中 1」**を取得。読み取りのみでメール送信・チャット開始なし。
- ElectronのOrca画面検証: 秘書のUIとAPIがないこと、一覧切替、既読保存、ページ移動後の保持、関連Todoを開く操作、Orcaを開く呼び出し、JSON書き出しを隔離fixtureで確認。
- Electronの依頼書洗練回帰検証: Quick 1問、Smart 3問、Deep 6問、Auto 3問、早期終了0問、grillingスキル指定18ターンを確認。
- レンダラーとSwift製Petsのビルド成功。Petsのコード署名検証成功。
- 公開なしのMacアプリ組み立て成功。`release/Maruta TODO.app` にこのワークスペースで起動可能なアプリを生成。
- `git diff --check` 成功。セッション画面のスクリーンショットを目視確認。

## 検証環境と制約

セットアップ環境のPATHに `node` / `npm` がなかったため、既存の同一バージョン依存パッケージを `node_modules` の無視対象シンボリックリンクで利用し、Electron内蔵Node 24.22.1で実行しました。Electron 45.2.1、React 19.3.1、Babel 8.1.0、sql.js 1.15.2はpackage.jsonの指定と一致します。パッケージ定義・lockfileと既存の依存先は変更していません。

コマンド例（通常の `node` / `npm` がある環境では仕様書の標準コマンドを使用）:

```sh
ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/Electron.app/Contents/MacOS/Electron --test test/*.test.cjs
ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/Electron.app/Contents/MacOS/Electron scripts/build.mjs
node_modules/electron/dist/Electron.app/Contents/MacOS/Electron test/orca-ui-smoke.cjs
node_modules/electron/dist/Electron.app/Contents/MacOS/Electron test/grilling-ui-smoke.cjs
```

Electron GUIテストではmacOSの `sandbox_extension_issue_file_to_process ... Operation not permitted` 警告が出ましたが、画面操作の検証は完了し終了コード0でした。Petsのドラッグ・犬種切替・視差効果などの実機GUI手動操作は今回実施せず、表示部分の既存実装維持とSwiftコンパイルで確認しています。Botチャットを実際に前面へ切り替える操作はユーザーのOrca表示を変えるため実行せず、公式CLIのhelp、実際の読み取りJSON、実装とコンパイルを確認しました。

Petsの新着返信状態はOrca側の既読と同期しません。旧秘書メールによる結果はセッション履歴から再判定するため、最初に新着表示される場合があります。PRの作成、リリース公開、マージは行っていません。

## 追加改修: Botアイコンと第一階層の状態表示

2026-12-26の追加依頼に対応しました。公式Botチャット所属情報からBotを判定し、Botはロボット、通常セッションはチャット、通常ワークツリーはフォルダのアイコンで区別します。第一階層の行は配下の各実行状態を件数付きで集計し、展開しなくても複数の現在状態を確認できます。Botの一時停止も反映します。既存の要対応表示、既読、Todoリンク、Petsは維持しています。

- 自動テスト: **237件成功、失敗0件**。Bot所属判定・改名されたチャット・名前が似た通常セッション・一時的な照会失敗・一時停止、混在する状態集計を検証。
- Electron画面検証成功: ワークツリー別／セッション別のBot専用アイコン、折りたたんだグループの作業中／待機中／入力待ち、一時停止Bot、既存の既読・Todo・Orcaを開く呼び出し・JSON書き出しを確認。スクリーンショットを目視確認。
- 実Orcaへの読み取り接続で11セッション中1件をBotチャットとして識別し、実行状態 `done` を取得。「待機中」として表示する対象を確認。
- レンダラーとPetsを再ビルドし、新版Macアプリの組み立て・署名検証成功。
- 起動対象: `release/Maruta TODO.app`。旧版は `release/Maruta TODO.previous-bot-status-20261226.app` に保持し、起動中プロセスを終了・再起動しませんでした。

起動中のアプリには変更を自動反映していません。未保存内容を保存してから通常終了し、起動対象の新版を開き直す必要があります。公開・マージは行っていません。

## 追加改修: ワークツリー単位の集約

2026-12-26の追加依頼に対応しました。従来も生のworktree IDによるグループ化はありましたが、Orcaの正式な識別キー・表示名を使わず、所属不明のセッションを一つにまとめていました。`worktree list` の `identity.key` を優先して実際のワークツリーごとに集約し、取得できない場合は正規化したworktree IDにフォールバックします。親行に正式なワークツリー名、子行に所属する全セッションを表示し、同名の別ワークツリーにはパスを添えます。所属不明は無関係なセッションを混在させず個別表示します。

- 自動テスト: **240件成功、失敗0件**。同一ワークツリーの複数セッション、異なるセレクタ表記、同名の別ワークツリー、正式な表示名、所属不明の分離を検証。
- Electron画面検証成功: 同一Work親行の2セッション、同名Workの別グループとパス、第一階層の状態集約、Bot専用アイコン、セッション別表示、既読・Todo・共有の回帰を確認。
- 実Orcaへの読み取り接続で11セッションを取得し、9件に正式なワークツリー識別キーを付与。同名の `main` 4グループが異なるワークツリーとして分離されることを確認。
- 起動対象の `release/Maruta TODO.app` を再ビルド・署名検証。直前の版を `release/Maruta TODO.previous-worktree-groups-20261226.app` に保持。
- 起動中アプリは終了・再起動していません。未保存内容を保存して通常終了し、新版を開き直す必要があります。公開・マージなし。
