# Orca bots と Pets

Petsはデスクトップの犬を維持し、Orca botsの開いているチャットを一覧表示します。Bot名・チャット名・作業状態を表示し、クリックで該当チャットをOrcaで開きます。犬のドラッグ、犬の切り替え、非表示・再表示、TODO終了後の常駐、視差効果を減らす設定への対応は継続します。

## 公式CLIとの接続

インストール済みOrcaの `orca bot --help`、`orca bot chats --help`、`orca bot chats open --help` と実際のJSON応答で確認した次のコマンドを使用します。全呼び出しは `--environment local --json` 付きです。実行ファイルは `ORCA_CLI_COMMAND`、未指定時は `/Applications/Orca.app/Contents/Resources/bin/orca` です。

- `bot list`: 到達可能なBot名と一時停止状態。
- `bot chats --bot <name>`: 開いているBotチャット、最新発言、更新時刻。
- `bot work list --bot <name>`: Botが担当に委ねたローカル作業の稼働・入力待ち。Bot自身が待機していても担当の作業中は犬が動きます。
- `agent list`: チャットIDに一致するローカルセッションの作業状態。無関係な作業セッションはPetsに表示・集計しません。
- `bot chats open <chat-id> --bot <name> --focus`: クリックしたチャットを表示。

通常5秒ごとに更新します。照会が完了するまで次の更新を重ねません。Bot一覧取得失敗時は接続待ちを表示し、個別Botの照会失敗は残りのBotを表示しつつ通知します。状態を取得できないチャットは「状態不明」、停止中Botは「一時停止」です。Bot未登録でも犬は維持します。作業中は犬が動き、入力待ち・ブロック・失敗は注意表示します。

Orca CLIはBotの既読フラグを提供しません。「新着返信」のバッジはPets独自の確認状態で、チャットを開く操作が成功したときに最新返信のハッシュを確認済みとして保存します（返信本文は保存しません）。Orcaで直接開いたこととは同期しません。作業中の古い返信は新着に数えません。初回は既存の返信も新着になります。Orca内部のSQLite・profile状態・非公開RuntimeClientには依存しません。

## セッション一覧と秘書相談の削除

サイドバーの「Orca セッション」（⌘2）は、Bot以外も含むローカルOrcaセッションを引き続き表示します。ワークツリー別／セッション別、関連Todo、質問・結果の表示と既読保存、Orcaで開く導線を保持しています。セッションの開き方とTodo詳細での紐付け機能は従来どおりです。

秘書相談、依頼・送信履歴の画面、秘書の自動起動・メール送信、専用IPC・実装・評価スクリプトを削除しました。セッション一覧は `agent list` / `agent read` とTodo紐付けだけから構築し、秘書セッションの起動やメールボックスの読み取りを行いません。旧秘書のDBテーブルや保存ファイルは破壊せず残しますが、この版では表示・再送しません。既存のセッション表示設定・通常セッションの結果の既読状態は引き継ぎます。旧秘書メールを元に判定していた結果は、セッション履歴による判定に変わり、初回に新着として表示される場合があります。Todo詳細のCodex相談、依頼書の洗練、共有・バックアップは継続します。

## 検証

- `npm test`: セッション一覧・Orca操作・Todo・共有・バックアップ等のテスト。
- `npm run build`: レンダラーとSwift製Petsをビルド。
- `swiftc native/pets/BotActivity.swift test/pets-bots.swift -o /tmp/maruta-pets-tests && /tmp/maruta-pets-tests`: CLI応答モデル、Botと通常セッションの分離、作業状態、新着返信・既読・停止状態。
- `swiftc native/pets/BotActivity.swift native/pets/OrcaActivity.swift test/pets-cli-smoke.swift -o /tmp/maruta-pets-cli-smoke && /tmp/maruta-pets-cli-smoke`: インストール済みOrcaを使った読み取り専用の実接続検証。
- `node_modules/.bin/electron test/orca-ui-smoke.cjs`: 隔離データとCLI fixtureで一覧切替・既読・Todoリンク・旧相談API削除・共有を確認。

この変更はリリース公開やマージを行いません。
