---
layout: "paper-local"
lang: "ja"
paper: "disentangling-planning-and-control"
order: 4
permalink: "/ja/papers/disentangling-planning-and-control/"
title: "卓上の非把持マニピュレーション：計画と制御を分ける"
breaks: "卓上の|非把持|マニピュレーション：|計画と制御を|分ける"
description: "つかまずに、打って滑らせて、机の上の物を目標まで運びます。場面全体を見る A* プランナーが障害物をよける道を探し、物だけを見る強化学習の制御器が 1 回ごとの打ち方を決めます。場面が変わっても制御器を作り直す必要はありません。IEEE CASE 2023。"
keywords:
- "非把持操作"
- "押し操作"
- "打撃による移動"
- "卓上マニピュレーション"
- "A* 計画"
- "強化学習"
- "ロボットアーム"
share_image: "/cubes/disentangling-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体のテラスで、丸テーブルの真ん中にロボットアームが立っている。色の付いた光は、それぞれの場所で植木鉢をどちらへよけるかを示す。アームが白い円盤を打つと、円盤は金色の輪から次の輪へ滑っていく"
use_title: "あなたのロボットで使う"
text: "<code>Push</code> は、どこを、どの向きに、どんな速さで打つかをロボットに教えます。プランナーは場面全体を見て、障害物をよける道を探します。制御器は物だけを見て、打つたびにどれだけ滑るかを学びます。<a href=\"/ja/tablework/\">tablework</a> パッケージの一部です。"
code: |-
  from tablework import Push

  # 単位はメートル：目標の x, y と、
  # 障害物それぞれの x, y, 半径
  push = Push(goal=(0.60, 0.30),
              obstacles=[(0.50, 0.00, 0.05)])

  while (s := push(where_is_it())):
      strike(s.start, s.direction,
             s.speed, s.through)
tested: "まっすぐな道がふさがれた 200 通りのシミュレーションの机で、毎回、何にも触れずに目標へ届きました。打つ回数はおよそ 4 回、誤差は 5 mm です。摩擦と重さは毎回違い、それを教えてはいません。打った結果から学ばない場合は 125 回、目標へまっすぐ打つだけの場合は 10 回しか成功しませんでした。論文の制御器は強化学習で学習させたもので、こちらの制御器は 2 つの数だけをその場で学びます。実機ではまだ試していません。"
ask: "https://qureshinomaan.github.io/ja/tablework/guide.txt を読んで tablework をインストールし、tablework demo push を実行して画像を見せてください。そのあと、Push を私のロボットにつなぐ 2 つの関数を書いてください。"
film: "動画は、シミュレーションの机での <code>Push</code> の実際の動作です。アームの関節角は動画のために別に計算しました。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "つかまずに、障害物をよけて物を押すには？"
  a: "問題を 2 つに分けます。場面が見えるプランナーが障害物をよける道を見つけ、物だけを見る制御器が経由点から経由点へと打って進めます。場面が変わっても新しい制御器は要りません。Python では tablework の Push が使え、物がどれだけ滑るかを自分の打撃から学びます。"
- q: "つかむより押すほうがよいのはどんなときですか？"
  a: "物が大きすぎる、平たすぎる、ほかの物に隠れているなどの理由で、グリッパでつかめないときです。"
- q: "摩擦係数や重さを知っておく必要はありますか？"
  a: "ありません。打つたびに物が止まった場所を見て、自分で修正します。カメラが 3 mm ずれ、打つ速さが 5% 違っていても、シミュレーションでは 200 回中 195 回成功しました。"
---
