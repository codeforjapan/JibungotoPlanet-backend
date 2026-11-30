// yarn build（tsc）の .js が .ts の隣に残っていると、ts-node は既定でそちらを先に読み込み、古いコードで動いてしまう。
// スクリプトの最初の import で読み込み、.ts が .js より先に読み込まれる設定になっていなければ止める
// （tsconfig.json の preferTsExts が効いていれば止まらない。-P で別の tsconfig を指定した場合などのための確認）
// 実行するスクリプトだけで import する（jest では require.extensions が空なので、テストから読み込まれるモジュールで import すると止まってしまう）
export {}

const extensions = Object.keys(require.extensions)
const ts = extensions.indexOf('.ts')
if (ts < 0 || ts > extensions.indexOf('.js')) {
  console.error(
    '.js would be loaded before .ts. run with: npx ts-node --prefer-ts-exts <script>'
  )
  process.exit(1)
}
