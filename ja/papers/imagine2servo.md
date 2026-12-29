---
layout: "paper-local"
lang: "ja"
paper: "imagine2servo"
order: 2
permalink: "/ja/papers/imagine2servo/"
title: "Imagine2Servo：拡散モデルが目標画像を描く、賢いビジュアルサーボ"
breaks: "Imagine2Servo：|拡散モデルが|目標画像を描く、|賢い|ビジュアルサーボ"
description: "Imagine2Servo は、次に何が見えるはずかをロボットに想像させます。ファインチューニングした画像編集の拡散モデルが、いまのカメラ画像と言葉による指示から次のサブゴール画像を描き、ビジュアルサーボがカメラの映像がそれと一致するまでロボットを動かします。目標画像を前もって用意する必要はありません。IROS 2024（口頭発表）。"
keywords:
- "Imagine2Servo"
- "ビジュアルサーボ"
- "拡散モデル"
- "目標画像生成"
- "サブゴール"
- "InstructPix2Pix"
- "世界モデル"
- "言語指示"
- "マニピュレーション"
- "フィジカルAI"
- "オプティカルフロー"
share_image: "/cubes/imagine2servo-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体のダイニングルームにロボットアームがいる。金色の枠は、カメラが次に見るはずの眺めを示す。色の付いた光は、画面の中で物があとどちらへ動くべきかを示し、想像した眺めの絵が壁に掛かっている。台座には go to the cactus（サボテンへ行って）と書かれている"
use_title: "あなたのロボットで使う"
text: "<code>Imagine</code> は論文のループをそのまま実装したもので、画像モデルは自由に選べます。モデルが、カメラに次に映るはずの画像を描きます。パッケージは、近くから本当にそう見えるかを確かめ、見えるまでロボットを動かします。それからモデルが次の画像を描きます。<a href=\"/ja/rtvs/\">rtvs</a> パッケージの一部です。"
code: |-
  from rtvs import Imagine, Setup

  def draw(picture, words):
      ...    # 画像編集モデルなら何でもよい

  setup = Setup.load("robot.json")
  robot = Imagine(draw, setup)
  while not robot.done:
      v = robot(look(), "go to the red mug")
      send_speeds(v)
tested: "画像モデルの代わりに練習用の部屋が絵を描き、わざと少し崩したテストでは、8 回とも到達し、誤差はおよそ 2 cm でした。画像モデルはパッケージに入っていません。<code>rtvs pairs</code> は録画から InstructPix2Pix（論文で使ったモデル）の学習用画像ペアを作り、<code>from_diffusers</code> は学習済みモデルをつなぎます。いまのところシミュレーションでのみ試しており、実機ではまだ試していません。"
ask: "https://qureshinomaan.github.io/ja/rtvs/guide.txt の第 5 節を読んでください。画像モデルの役はあなたです。写真 now.png を見て、赤いマグカップに 20 cm 近づいたときの眺めを描き、rtvs possible で確かめ、ロボットに何を送ればよいかを rtvs step で教えてください。"
film: "動画の「次の眺め」は、画像モデルの代わりに部屋そのものを描画し、少し崩したものです。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "自分のロボットで Imagine2Servo を動かすには？"
  a: "Python パッケージ rtvs の Imagine を使います。画像編集モデルはご自分で用意してください。たとえば論文と同じように、自分の録画で InstructPix2Pix を学習させます。学習用の画像ペアの作成、描かれた画像の確認、カメラにそれが映るまでロボットを動かすところはパッケージが行います。論文の研究コードは https://github.com/pranjali-pathre/Imagine2Servo にあります。"
- q: "画像生成モデルでどうやってロボットを制御するのですか？"
  a: "動作ではなく、目標を想像させます。Imagine2Servo では、デモンストレーションでファインチューニングした InstructPix2Pix が、いまの画像と指示から、目標へ向かう途中の次の眺めを描きます。次にビジュアルサーボの制御器 RTVS が、カメラにその眺めが映るまでロボットを動かします。想像した目標が変わらなくなるまで、この 2 つを繰り返します。"
- q: "Imagine2Servo は世界モデルですか？"
  a: "厳密には違いますが、近い関係にあります。世界モデルと同じく未来の観測を予測します。拡散モデルが、いまのカメラ画像と言葉による指示から、ロボットが次に見るはずの眺めを生成します。ただし、取りうる動作それぞれの結果を予測するわけではなく、動作はビジュアルサーボの制御器が求めます。論文では visual foresight model と呼んでいます。"
- q: "VLA（視覚・言語・行動）モデルとの違いは？"
  a: "VLA モデルは画像と言語を直接ロボットの動作に変換します。Imagine2Servo は次のサブゴールの画像に変換し、動作はサーボ制御器に任せます。ロボットが動く前に、そのサブゴールを人が見て確かめられます。"
- q: "性能はどのくらいですか？"
  a: "論文の RLBench の到達タスクでは、成功率はカメラ 1 台で 0.65、複数視点で 0.75 でした。サブゴールを想像しない RTVS は 0.25 です。実機の xArm7 では、形状分類で 10 回中 8 回、積み重ねで 10 回中 7 回成功しました。"
---
