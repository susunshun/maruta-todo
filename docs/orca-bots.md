# Orca bots と Pets

Petsはデスクトップの犬を維持し、Orcaのローカル通常セッションとBotの開いているチャットを一つの一覧で表示します。Botはチップのアイコン、通常セッションは会話アイコンで区別し、所属・名前・作業状態を表示します。Bot行は対象チャットを直接開き、通常チャット行は所属ワークツリー、通常ターミナル行は該当ターミナルを開きます。犬のドラッグ、犬の切り替え、非表示・再表示、TODO終了後の常駐、視差効果を減らす設定への対応は継続します。

## 公式CLIとの接続

インストール済みOrcaの `orca bot --help`、`orca bot chats --help`、`orca bot chats open --help` と実際のJSON応答で確認した次のコマンドを使用します。全呼び出しは `--environment local --json` 付きです。実行ファイルは `ORCA_CLI_COMMAND`、未指定時は `/Applications/Orca.app/Contents/Resources/bin/orca` です。

- `bot list`: 到達可能なBot名と一時停止状態。
- `bot chats --bot <name>`: 開いているBotチャット、最新発言、更新時刻。
- `bot work list --bot <name>`: Botが担当に委ねたローカル作業の稼働・入力待ち。Bot自身が待機していても担当の作業中は犬が動きます。
- `agent list`: ローカルのchat/terminalでセッションIDを持つ行を取得。BotチャットのIDを除いて通常セッションを結合し、ID重複は最新の行にまとめます。Petsは作業状態ごとの見出し（作業中・完了など）でまとめ、各区分内で通常・Botを通して更新時刻の降順（同時刻は識別キー順）に並べます。表示件数を制限せずスクロールで全件を確認できます。
- `agent show`: 通常行のクリック時にセッションID・現在のkind/worktreeId/paneKeyを再照合。通常チャットは `worktree activate`、ターミナルは `terminal list` の正確なpaneとhandleを特定して `terminal switch`。通常チャットの個別タブ選択とfolder型ワークスペースのactivateは現行公式CLI非対応のため、その範囲はOrca内で選択することをツールチップ／エラーに明示します。
- `bot chats open <chat-id> --bot <name> --focus`: クリックしたBotチャットをOrca内で選択。`ok`、Bot名、chatId、sessionId、`focused`を照合した後、macOSのOrcaアプリを前面化し、実際に前面プロセスになったことを確認します。選択や前面化が失敗した場合は一覧に再試行メッセージを残し、新着返信は既読にしません。

通常5秒ごとに更新します。照会が完了するまで次の更新を重ねません。通常セッションとBotは独立して取得し、片方の取得失敗で他方を消しません。Bot照会の一時失敗時は最後に確認できた公式所属を保持し、取得できない項目を一覧に通知します。両方へ接続できない場合は接続待ちです。状態を取得できないチャットは「状態不明」、停止中Botは「一時停止」です。Bot未登録でも犬は維持します。作業中は犬が動き、入力待ち・ブロック・失敗は注意表示します。

Orca CLIは安定した返信IDやBotの既読フラグを提供しません。PetsとTODO一覧は `agent read --limit 100` の最後のassistant返信と、それより前の最後のuser依頼から同じ返信識別子を作ります。活動時刻は識別に含めず、返信本文が同じでも直前の依頼が異なれば別の返信です。作業中の古い返信は新着にしません。履歴のID・プレビューが合わない、または履歴取得に失敗した場合は新しい既読を作らず、取得を再試行します。

既読は両画面共通の `~/Library/Application Support/Maruta TODO/session-receipts-v1/<session-hash>/<reply-hash>.json` へ、返信ごとの独立ファイルとして原子的に保存します。本文は保存しません。Petsの通知から対象を開いて前面化を確認したとき、またはTODO一覧で報告を展開・「既読にする」を押したときに、その時点で表示した返信だけを確認済みにします。Orcaで直接開いたこととは同期しません。TODOの「回答待ち」等の作業上の対応ラベルは、返信を読んでも解決済みにはなりません。

以前のUserDefaults `marutaBotReadReplies` とlocalStorage `maruta.secretary.readResults` は削除・初期化しません。現在の返信と旧ハッシュが厳密に一致した記録だけを共有ストアへ移し、一度使った旧ハッシュはその返信に固定します。対応が証明できない古い記録を根拠に新しい返信を既読にはしません。初回に取得する未確認の既存返信も新着になります。Orca内部のSQLite・profile状態・非公開RuntimeClientには依存しません。

通常は次の5秒更新で他画面の確認状態を反映し、Petsは一覧を開く時にもファイルを再確認します。書き込み失敗・遷移失敗は未読のままエラーを表示します。古いナビゲーションや既読要求が遅れて完了しても、その古い返信のファイルしか作りません。開いたままの報告に次の返信が届いた場合は、自動では既読にせず、改めて表示を開くか「既読にする」を押します。

CLIの履歴にはmessage ID・発言時刻がなく、最大100エントリーです。同じ依頼と同じ返信の完全な反復は区別できず、100件内に依頼がなければ返信本文だけで識別します。またプレビューと履歴の両方が同じ先頭を持つ古い応答の場合は判別できない範囲があります。これらを時刻から推測して既読にせず、利用できる会話内容の範囲で扱います。

## セッション一覧と秘書相談の削除

サイドバーの「Orca セッション」（⌘2）は、Bot以外も含むローカルOrcaセッションを引き続き表示します。ワークツリー別／セッション別、関連Todo、質問・結果の表示と既読保存、Orcaで開く導線を保持しています。セッションの開き方とTodo詳細での紐付け機能は従来どおりです。

Botホーム／チャットは `bot list` / `bot chats` のチャットIDで判別します。委任作業は `bot work list` のDispatch IDから `orchestration worker-show --full` を照会し、ローカルの `processIncarnation=structured:<session-id>` と現在のワークツリーIDがともに一致する場合に所属を付けます。確認できない作業・リモート作業は名前から推測しません。Botの行はプロジェクト列・セッション名にロボットアイコンを表示します。通常セッションは会話、プロジェクトはフォルダ、ワークツリー名は分岐のアイコンです。名前の一致では判別しません。一時的に所属情報を取得できない場合は、最後に確認できた所属を保持します。

ワークツリー別表示は、最初の比較モック `session-layouts-c93f.html` の「02 コンパクト表」を採用しています。列は「更新／プロジェクト／ワークツリー／状態／セッション」の5列で、更新36px・状態72pxは固定し、プロジェクト名・ワークツリー名は表示中の文字とアイコン、見出しの実寸を測って1行に収まる必要幅を確保します。残りをセッションへ割り当て、セッション幅は最低300pxに保ちます。名称列は必要幅以上に広げず、名称自体を折り返したり省略したりしません。狭幅や極端な長名は表内の横スクロールで全文を確認でき、補助ツールチップも維持します。Bot所属や識別パスの補足は名称とは別の行です。列順のみの変更で、行のソート順は変えていません。各セッションを一行として所属を繰り返し表示し、ワークツリーごとに連続する行と細い罫線で区切ります。後のA/B/Cモックのセル結合や状態順ソートは採用しません。

`worktree list` の正式な `identity.key` を優先して同じワークツリーのセッションをまとめます。取得できない場合は正規化したworktree IDを使用し、表示名だけで結合しません。同名の別プロジェクト・ワークツリーには識別パスを添え、所属不明のセッションは混在させません。プロジェクト名は `project list` の正式名、取得できない場合はリポジトリ名を表示します。空欄や `-` のBot行は「Bot」、通常行は「プロジェクト不明」と表示します。Bot名の横にはロボットアイコンを添え、実プロジェクトのある委任先では実名・ワークツリー名に加えてBot名を補足します。

状態列には回答待ち・新着結果などの対応表示と、作業中・入力待ち・待機中・失敗・一時停止などの実行状態を表示します。`done` は「完了」、`idle` は「待機中」として別に表示し、Botホーム／チャットではBotの一時停止を優先します。委任先の作業状態は実際のセッション状態を表示します。ワークツリー全体の状態件数はプロジェクトセルのツールチップにも残しています。

すべてのセッション行は展開不要で常時表示します。セッション名を開くと報告本文、成果物、Orcaで開く操作、既読操作、関連Todoへのリンクを利用できます。更新時刻は表で時分、ツールチップで日付も確認できます。狭い幅では表だけを横スクロールさせます。セッション別表示と結果の既読保存は引き続き利用できます。

秘書相談、依頼・送信履歴の画面、秘書の自動起動・メール送信、専用IPC・実装・評価スクリプトを削除しました。セッション一覧は `agent list` / `agent read`、Bot所属情報とTodo紐付けから構築し、秘書セッションの起動やメールボックスの読み取りを行いません。旧秘書のDBテーブルや保存ファイルは破壊せず残しますが、この版では表示・再送しません。既存のセッション表示設定・通常セッションの結果の既読状態は引き継ぎます。旧秘書メールを元に判定していた結果は、セッション履歴による判定に変わり、初回に新着として表示される場合があります。Todo詳細のCodex相談、依頼書の洗練、共有・バックアップは継続します。

## 検証

- `npm test`: セッション一覧・Orca操作・Todo・共有・バックアップ等のテスト。
- `npm run build`: レンダラーとSwift製Petsをビルド。
- `swiftc native/pets/BotActivity.swift test/pets-bots.swift -o /tmp/maruta-pets-tests && /tmp/maruta-pets-tests`: CLI応答モデル、Botと通常セッションの分離、作業状態、新着返信・既読・停止状態。
- `swiftc native/pets/BotActivity.swift native/pets/OrcaActivity.swift test/pets-cli-smoke.swift -o /tmp/maruta-pets-cli-smoke && /tmp/maruta-pets-cli-smoke`: インストール済みOrcaを使った読み取り専用の実接続検証。
- `node_modules/.bin/electron test/orca-ui-smoke.cjs`: 隔離データとCLI fixtureで一覧切替・既読・Todoリンク・旧相談API削除・共有を確認。

この変更はリリース公開やマージを行いません。

Petsの「通知」は犬の新着バッジとクリックで開く一覧です。OSの通知センターは使いません。クリック判定はドラッグと分離し、非アクティブ時の行の最初のクリックも受け取ります。通知行はBot名・生のチャットIDを保持し、委任作業の件数表示をクリックしたチャットのIDと取り違えません。委任作業の件数は補足表示で、作業IDへの直接リンクではありません。通常・Botの返信は上記の共有レシートで確認し、セッションIDで独立させます。通常ターミナルは公式focus確認、通常チャットは所属ワークツリーのactivate確認を行い、Orcaが前面になってから確認済みにします。

Petsの対象照合のテスト: `swiftc native/pets/BotActivity.swift native/pets/OrcaActivity.swift native/pets/SessionReceipts.swift native/pets/PetsNavigation.swift test/pets-navigation.swift -o /tmp/maruta-pets-navigation && /tmp/maruta-pets-navigation`。

混在表示・通常ナビゲーションの回帰テスト: `swiftc native/pets/BotActivity.swift native/pets/OrcaActivity.swift native/pets/SessionReceipts.swift native/pets/PetsNavigation.swift test/pets-ordinary-navigation.swift -o /tmp/maruta-pets-ordinary && /tmp/maruta-pets-ordinary`。

共有既読の回帰: `node --test test/session-receipts.test.cjs`、Macの両画面統合: `Electron test/orca-read-state-ui.cjs`（ビルド後、すべて隔離fixture）。Nativeの実取得経路: `swiftc native/pets/BotActivity.swift native/pets/SessionReceipts.swift native/pets/OrcaActivity.swift test/pets-read-cycle.swift -o /tmp/maruta-read-cycle && /tmp/maruta-read-cycle`。

Petsには「作業中」「完了」の見出しと件数を表示します。完了の新着返信件数は見出しに別記し、既読にした完了行も完了欄に残します。入力待ち・ブロック・失敗・一時停止・待機中・状態不明はそれぞれ別区分です。作業区分はOrcaのstateだけで決まり、既読レシートや新着の有無では移動しません。TODOはコンパクト表の状態列で作業中と完了を区別し、ワークツリーの並べ方や列順は維持します。

復元表示の実画面回帰: `Electron test/orca-read-state-ui.cjs --work-sections`（ビルド後、通常／Botそれぞれのworkingとdoneを使う隔離fixture）。
