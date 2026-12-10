/* ============================================================
   16. 共有シートからの登録

   Google マップで店を見つけたら、★お気に入りを押すついでに
   「共有」→「食べ探」を選ぶだけで登録できるようにします。

   Android で PWA（ホーム画面に追加）にすると、manifest の share_target が効いて
   共有先の一覧にこのアプリが出ます。共有されると次の形で開きます。

     https://（このアプリのURL）/?title=...&text=...&url=...

   ■ 気をつけること
     ・受け取ったらすぐ history.replaceState でURLを消すこと。
       消さないと、再読み込みや PWA の再開のたびに同じ店が登録されてしまいます。
     ・Google マップが送ってくる中身は端末や状況で形が変わります。
       推測で決めつけず、必ず確認画面を出して人に直してもらいます。
   ============================================================ */
let SHARE = null;      // { name, addr, url } 共有されてきた内容

/** 起動時に1回だけ呼ぶ（20-boot.js）。共有で開かれたかを見る */
function handleShare(){
  if(typeof location === 'undefined') return;
  const q = new URLSearchParams(location.search || '');
  if(!q.has('title') && !q.has('text') && !q.has('url')) return;

  const rawTitle = q.get('title') || '', rawText = q.get('text') || '', rawUrl = q.get('url') || '';
  SHARE = parseShared(rawTitle, rawText, rawUrl);
  SHARE.raw = { title: rawTitle, text: rawText, url: rawUrl };   // 調整用。実物を見て parseShared を直したら消す

  /* URLからパラメータを消す。これを忘れると再読み込みで二重登録になる */
  try{ history.replaceState(null, '', location.pathname); }catch(e){}

  TAB = 'data'; SEL.sub = 'share';
}

/* Google マップの共有テキストには、住所の代わりに電話番号の行が
   混ざっていることがある。数字・記号だけの行（日本語を含まない）で
   数字が9桁以上あれば電話番号とみなし、キーワード欄には入れない */
function looksLikePhone(s){
  const t = String(s ?? '').trim();
  if(!t || !/^[+0-9()\-\s]+$/.test(t)) return false;
  return (t.match(/\d/g) || []).length >= 9;
}

/** 共有されたテキストから店名・住所・URLを取り出す */
function parseShared(title, text, url){
  const all = [title, text].filter(Boolean).join('\n');
  const urls = all.match(/https?:\/\/\S+/g) || [];
  const link = url || urls[0] || '';

  /* URLの行を取り除いた残りを上から見る。1行目を店名にする */
  const lines = all.split('\n')
    .map(s => s.trim())
    .filter(Boolean)
    .filter(s => !/^https?:\/\//.test(s))
    .map(s => s.replace(/https?:\/\/\S+/g, '').trim())
    .filter(Boolean);

  /* 2行目以降から、電話番号っぽくない最初の行を住所の手がかりにする。
     見つからなければ（電話番号しか無い等）キーワード欄は空のままにする */
  const addr = lines.slice(1).find(l => !looksLikePhone(l)) || '';

  /* URLからも店名や座標が取れることがあるので、足りない分を補う */
  const ex = parseMapsUrl(link);
  return {
    name: lines[0] || ex.name || '',
    addr,
    url:  link,
    lat:  ex.lat, lng: ex.lng,
    placeId: ex.placeId, srcId: ex.srcId,
  };
}

/* ------------------------------------------------------------
   確認して登録する
   ------------------------------------------------------------ */
function shareFormHTML(){
  if(!SHARE) return '';
  return `
    <h3 class="mt">共有された店</h3>
    <div class="note">
      <label class="lbl">店名</label>
      <input id="sh-name" class="fld" type="text" value="${esc(SHARE.name)}"
             placeholder="店名を入れてください">
      <label class="lbl">キーワード<span class="mini">（駅名・エリア・特徴など。空白/カンマ/スラッシュ区切りでタグにもなります）</span></label>
      <input id="sh-addr" class="fld" type="text" value=""
             placeholder="例: 新宿 / つけ麺 / 一人向き" oninput="updateShareTagsPreview(this.value)">
      <div id="sh-tags-preview" class="tags mt">${shareTagsPreviewHTML('')}</div>
      <label class="lbl">リスト<span class="mini">（任意）</span></label>
      <input id="sh-list" class="fld" type="text" value="${esc(shareDefaultList())}"
             placeholder="例: 共有から">
      ${SHARE.lat != null ? '<p class="mini mt">座標が読み取れました</p>' : ''}
      <div class="row gap mt">
        <button class="pri grow" onclick="saveShared()">この店を登録</button>
        <button onclick="cancelShared()">やめる</button>
      </div>
      <p class="mini">${DB.settings.apiKey
        ? '登録後、Google から座標・カテゴリ・営業時間を取りにいきます。'
        : '位置情報はあとでまとめて取得できます（設定タブでAPIキーを入れた場合）。'}</p>
      ${SHARE.raw ? `<details class="mt"><summary class="mini">受け取った内容（調整用）</summary>
        <p class="mini">title: ${esc(SHARE.raw.title)||'（空）'}</p>
        <p class="mini">text: ${esc(SHARE.raw.text)||'（空）'}</p>
        <p class="mini">url: ${esc(SHARE.raw.url)||'（空）'}</p>
        <p class="mini">→ 住所の手がかり: ${esc(SHARE.addr)||'（なし）'}</p>
      </details>` : ''}
    </div>`;
}
const shareDefaultList = () => '行ってみたい';    // 共有登録の既定リスト（確認画面で変更可）

/** キーワード欄の入力から、実際にタグになる語をその場でプレビューする */
function shareTagsPreviewHTML(v){
  return splitWords(v).map(t => `<span class="tag alt">${esc(t)}</span>`).join('');
}
/* 入力欄は作り直さず、プレビューの箱だけ差し替える（IME変換の途中で消えないように） */
function updateShareTagsPreview(v){
  const el = $('#sh-tags-preview'); if(el) el.innerHTML = shareTagsPreviewHTML(v);
}

function cancelShared(){ SHARE = null; SEL.sub = ''; render(); }

async function saveShared(){
  if(!SHARE) return;
  const name = (($('#sh-name')||{}).value || '').trim();
  if(!name){ alert('店名を入れてください'); return; }
  const kw   = (($('#sh-addr')||{}).value || '').trim();
  const list = (($('#sh-list')||{}).value || '').trim();

  const cand = newShop({
    /* addr には、Google マップの共有テキストから拾った住所の手がかり
       （SHARE.addr）をそのまま入れる。画面のキーワード欄には出さず、
       裏で Places への検索ヒントとして使うだけにしてある
       （同名のチェーン店を取り違えないようにするため）。
       tags には画面のキーワード欄に入れた語だけを分けて入れる */
    name, addr: SHARE.addr, tags: splitWords(kw), srcUrl: SHARE.url, src: 'share',
    placeId: SHARE.placeId || '', srcId: SHARE.srcId || '',
    lat: SHARE.lat, lng: SHARE.lng,
    lists: list ? [list] : [],
    status: SHARE.lat != null ? 'ok' : 'pending',
  });
  cand.nameKey = normName(name);
  cand.genres  = guessGenres(cand);

  /* すでに登録済みなら重ねるだけ。同じ店が二重に増えないようにする */
  const dup = findDup(cand, DB.shops);
  let target;
  if(dup.hit && !dup.check){
    target = mergeShop(dup.hit, cand);
    toast('すでに登録済みの店でした');
  }else{
    target = putShop(cand);
    toast('登録しました');
  }

  SHARE = null; SEL.sub = '';

  /* 位置や最寄り駅がまだなら、その場で取りにいく。取れなければキューに積んでおく */
  if(needsFetch(target)){
    if(!DB.queue.includes(target.id)) DB.queue.push(target.id);
    save(); render();
    if(DB.settings.apiKey && quotaLeft() > 0){
      try{ await resolveShop(target); clearHay(); }catch(e){ /* あとでまとめて取得する */ }
      save(); render();
    }
  }else{
    clearHay(); save(); render();
  }

  SEL.shop = target.id;
  TAB = 'shops';
  render();
}
