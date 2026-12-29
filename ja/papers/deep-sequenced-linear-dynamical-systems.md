---
layout: "paper-local"
lang: "ja"
paper: "deep-sequenced-linear-dynamical-systems"
order: 8
permalink: "/ja/papers/deep-sequenced-linear-dynamical-systems/"
title: "マニピュレーション方策の学習のための、深層逐次線形力学系"
breaks: "マニピュレーション|方策の学習の|ための、|深層|逐次線形力学系"
description: "ネットワークは目標を決めるだけで、学習した線形力学系が順番にロボットをそこへなめらかに引き寄せます。論文では、この微分可能な構造を帰納バイアスとして、ロボットのマニピュレーション方策の学習に使います。ICLR 2022 ワークショップ論文。"
keywords:
- "線形力学系"
- "帰納バイアス"
- "方策の構造"
- "強化学習"
- "模倣学習"
- "マニピュレーション"
- "安定性"
- "PyTorch"
share_image: "/cubes/sequenced-lds-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体の中庭で、ロボットアームが輪を棒に通している。数百の小さな光とテーブルの上の光は、線形システムがすべてを金色の目標へ引き寄せる様子を示し、手先も同じ規則に従う"
use_title: "あなたの学習コードで使う"
text: "<code>SequencedLDS</code> では、ネットワークは動作を直接出しません。目標を決めると、学習した数個の線形システムが交代でロボットをそこへ引き寄せます。何を学習しても、必ず目標へ向かって縮むだけです。普通の PyTorch モジュールで、<a href=\"/ja/stagepolicy/\">stagepolicy</a> パッケージの一部です。"
code: |-
  from stagepolicy import SequencedLDS

  policy = SequencedLDS(
      obs=39, act=4, horizon=500,
      # 動作が変える観測の番号：
      # 手の x, y, z とグリッパ
      state=[0, 1, 2, 3],
      # 1 ステップでどれだけ変わるか
      scale=[0.01, 0.01, 0.01, -0.1])

  # 5 つの動作を順番に実行する
  actions = policy(obs, t)
tested: "段階のある 3 つの小さなタスクで、それぞれ 3 回、100 万ステップずつ試行錯誤させました。普通のネットワークは 9 回とも失敗し、<code>SequencedLDS</code> は 5 回成功しました。鍋にふたをするのが 2 回、箱を壁の向こうへ移すのが 2 回、輪を棒に通すのが 1 回です。デモンストレーション 100 本から学習すると、輪のタスクでは群を抜いて良く（70%、普通のネットワークは 12%）、押すタスクでは劣りました（73%、普通のネットワークは 100%）。"
ask: "https://qureshinomaan.github.io/ja/stagepolicy/guide.txt を読んで stagepolicy をインストールし、私の学習スクリプトで SequencedLDS を試してください。動作を 1 つずつ送って、state と scale に何を入れるべきかを調べてください。"
film: "動画の方策は、このパッケージを使って試行錯誤でタスクを覚えました。新しい初期状態での成功率は 93% です。小さな光は手先と同じ規則で、ゆっくり動いています。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "逐次線形力学系でできた方策とは、どういうものですか？"
  a: "ネットワークは動作ではなく目標を出力します。学習した数個の線形システム y' = R (y - goal) + push が、交代でロボットを目標へ引き寄せます。R は必ず安定になるように作られているので、動きはなめらかで、目標で止まります。"
- q: "どんなときに向いていますか？"
  a: "輪を棒に通すように、決まった 1 か所へ正確に物を運ぶときです。良いデモンストレーションがそろっていて、タスクが簡単なら、普通のネットワークで足りることも多いです。"
- q: "state と scale には何を入れますか？"
  a: "state は動作によって変わる観測の番号、scale は動作が 1 のときに 1 ステップでどれだけ変わるかで、単位は観測に合わせます。1 つの次元にだけ動作 1 を送り、どの観測がどれだけ変わるかを見ればわかります。"
---
