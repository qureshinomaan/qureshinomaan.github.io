---
layout: "paper-local"
lang: "ja"
paper: "arc-length-value-function"
order: 5
permalink: "/ja/papers/arc-length-value-function/"
title: "弧長価値関数の学習：ピックアンドプレースの時間最適な順序をすばやく計画する"
breaks: "弧長価値関数の学習：|ピックアンド|プレースの|時間最適な順序を|すばやく計画する"
description: "ロボットアームはどれから取れば一番速いか。論文は、手先を 2 点間で動かすときに関節がどれだけ動くかを小さなネットワークに学ばせ、それを使ってピックアンドプレースの順序をリアルタイムに計画し、新しい逆運動学の方法も導きます。IJCNN 2023。"
keywords:
- "ピックアンドプレース"
- "作業順序計画"
- "時間最適"
- "逆運動学"
- "価値関数"
- "関節空間"
- "ロボットアーム"
- "配送計画問題"
- "Franka"
- "UR5e"
- "xArm7"
share_image: "/cubes/arc-length-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体の部屋で、丸テーブルの真ん中にロボットアームが立っている。色の付いた光は、いまの位置からテーブルの各点まで関節がどれだけ動くかを示す。手先から白い線が広がり、最初に触れた素焼きの花瓶が次に取るものになる"
use_title: "あなたのロボットで使う"
text: "<code>order</code> は、どの作業から始めるかと、それぞれの位置での関節角を答えます。必要なのは numpy だけで、学習もシミュレータも要りません。Franka Panda、UR5e、xArm7、Kinova Gen3 が最初から入っていて、ほかのアームは URDF ファイルから読み込めます。<a href=\"/ja/tablework/\">tablework</a> パッケージの一部です。"
code: |-
  from tablework import order

  # x, y, z（メートル、ロボットのベース座標系）
  jobs = [(pick, place), (pick, place)]
  plan = order("franka", jobs)

  plan.order     # どの作業を何番目にするか
  plan.joints    # それぞれの位置での関節角
tested: "ランダムな 10 個の作業を置いた 300 通りのシミュレーションの机で、よくある方法（手先の移動が最短になる順序）と比べて、関節の動きが平均 11% 減りました。一番良い机では 37% 減り、一番悪い机では変わりませんでした。論文の価値関数による方法は <code>how=\"learned\"</code> で使え、平均 10% 減ります。衝突の確認はしません。実機ではまだ試していません。"
ask: "https://qureshinomaan.github.io/ja/tablework/guide.txt を読んで tablework をインストールし、jobs.json のピックアンドプレースを UR5e がどの順序で行えばよいかを、関節角と一緒に教えてください。"
film: "動画の色は学習した価値関数で、順序もそれが決めたものです。この机は 50 万通りのランダムな机から、差が特にはっきりしているものを選びました。関節の動きは 9.1 ラジアンで、よくある方法では 16.0 ラジアンです。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "ロボットアームはどの順序で物を取ると一番速いですか？"
  a: "関節の動きが最も少なくなる順序です。手先の移動が最短になる順序とは、たいてい違います。机の上では近い 2 点でも、関節にとっては遠いことがあるからです。論文は小さなネットワークにこの距離を学ばせ、それを使って計画します。Python では tablework の order が使え、Franka Panda、UR5e、xArm7、Kinova Gen3、そして自分の URDF に対応しています。"
- q: "直線距離の順ではいけないのですか？"
  a: "かかる時間は関節の動きで決まりますが、作業は手先の位置で指定されます。両者をつなぐ簡単な式はなく、直線距離で並べるとその違いを無視することになり、アームが余計に動きます。"
- q: "自分のアームが一覧にないときは？"
  a: "Arm.load(\"my_robot.urdf\", hand=\"tool0\", tool=(0, 0, 0.12)) で URDF を読み込みます。MuJoCo のファイルでもかまいません。先へ進む前に、arm.where(arm.home) の値を実機の表示と見比べてください。"
---
