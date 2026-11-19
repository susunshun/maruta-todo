const {test}=require('node:test');
const assert=require('node:assert/strict');
const {safeLink,linkParts}=require('../electron/note-links.cjs');
test('メモのURLとリンク付き文章を表示文字列を保ってリンクにする',()=>{
 const parts=linkParts('資料 [仕様書](https://example.com/spec) と https://example.com/a?q=1&b=2。');
 assert.deepEqual(parts.filter(p=>p.href),[{text:'仕様書',href:'https://example.com/spec'},{text:'https://example.com/a?q=1&b=2',href:'https://example.com/a?q=1&b=2'}]);
 assert.equal(parts.at(-1).text,'。');
});
test('URLの括弧と文末の句読点を区別し、通常テキストを保つ',()=>{
 assert.equal(linkParts('(https://example.com/a_(b)).')[1].href,'https://example.com/a_(b)');
 assert.deepEqual(linkParts('リンクなし\n通常のメモ'),[{text:'リンクなし\n通常のメモ'}]);
 assert.equal(linkParts('[角\\[括弧\\]](https://example.com)')[0].text,'角[括弧]');
});
test('外部に開くURLはHTTPとHTTPSだけに制限する',()=>{
 for(const value of ['javascript:alert(1)','file:///etc/passwd','data:text/html,test','https://',null,{},'//example.com'])assert.equal(safeLink(value),null);
 assert.equal(safeLink('https://example.com'),'https://example.com/');
});
