---
layout: "paper-local"
lang: "ja"
paper: "time-indexing"
order: 3
permalink: "/ja/papers/time-indexing/"
title: "逐次マニピュレーションのための深層強化学習における帰納バイアスとしての時間インデックス"
breaks: "逐次|マニピュレーションの|ための|深層強化学習に|おける|帰納バイアスとしての|時間インデックス"
description: "決まった時間ごとに別の行動ヘッドを使う、シンプルな方策の構造です。段階の続くマニピュレーションタスクの深層強化学習で、出力ヘッドが 1 つだけの普通の方策を上回りました（Metaworld で評価）。IROS 2023 ワークショップ論文。"
keywords:
- "時間インデックス"
- "帰納バイアス"
- "深層強化学習"
- "マルチヘッド方策"
- "逐次マニピュレーション"
- "スキル学習"
- "PPO"
- "Metaworld"
- "Stable-Baselines3"
share_image: "/cubes/time-indexing-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体の中庭で、ロボットアームのそばの丸テーブルが 3 色に分かれた時計になっている。明るい針が時刻と、いま働く方策のヘッドを示す。1 つ目がふたを取りに行き、2 つ目が素焼きの鍋にふたをし、3 つ目がアームを元の位置に戻す"
use_title: "あなたの学習コードで使う"
text: "<code>TimeIndexed</code> は、複数のヘッドを持つ普通の PyTorch モジュールです。どのヘッドが働くかは時刻が決めます。学習コードのほかの部分は変えなくてかまいません。<a href=\"/ja/stagepolicy/\">stagepolicy</a> パッケージの一部で、PPO、模倣学習、4 つの小さな練習タスクも入っています。"
code: |-
  from stagepolicy import TimeIndexed

  policy = TimeIndexed(39, 4, heads=3)
  # t：エピソードがどこまで進んだか（0 から 1）
  action = policy(obs, t)[:, 0]

  # Stable-Baselines3 で使う場合
  from stagepolicy import sb3
  PPO(sb3.TimeIndexedPolicy, sb3.WithTime(env))
tested: "段階のある 3 つの小さなタスクで、それぞれ 3 回、100 万ステップずつ試行錯誤させました。普通のネットワークは 9 回とも失敗し、時刻を入力に加えても同じでした。<code>TimeIndexed</code> は 4 回成功しました。鍋にふたをするタスクでは 3 回とも、輪を棒に通すタスクでは 1 回です。良いデモンストレーションが 100 本あれば、普通のネットワークも 3 つのうち 2 つを覚えます。"
ask: "https://qureshinomaan.github.io/ja/stagepolicy/guide.txt を読んで stagepolicy をインストールし、私の学習スクリプトに TimeIndexed を組み込んでください。ほかは何も変えず、2 つの結果を比べてください。"
film: "動画の方策は、このパッケージを使って試行錯誤でタスクを覚えました。薄い線は、ほかの 2 つのヘッドならどこへ動くかを示します。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "段階のあるマニピュレーションで、PPO が途中で止まってしまうのはなぜですか？"
  a: "1 つのネットワークが、まったく違うことを順番にこなし、切り替えのタイミングも自分で見つけなければならないからです。論文では方策に複数のヘッドを持たせ、どれが働くかを時刻に決めさせます。Python では stagepolicy の TimeIndexed が使えます。普通の PyTorch モジュールで、Stable-Baselines3 にも対応しています。"
- q: "時間インデックスとは何ですか？"
  a: "方策に複数の行動ヘッドを持たせ、それぞれを決まった時間ずつ順番に使うことです。タスク全体を 1 つの出力ヘッドで済ませる代わりに、各ヘッドは「近づく」「つかむ」といった 1 つの基本動作だけを覚えます。"
- q: "ヘッドはいくつにすればよいですか？"
  a: "タスクの段階の数くらいが目安で、まずは 3 つから試してください。エピソードはヘッドの数で等分されるので、エピソードの長さはタスクにかかる時間に合わせてください。"
---
