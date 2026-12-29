---
layout: "paper-local"
lang: "zh"
paper: "deep-sequenced-linear-dynamical-systems"
order: 8
permalink: "/zh/papers/deep-sequenced-linear-dynamical-systems/"
title: "用于操作策略学习的深度顺序线性动力系统"
breaks: "用于操作策略学习的|深度顺序|线性动力系统"
description: "网络只负责设定目标，由几个依次工作的可学习线性动力系统把机器人平稳地拉过去。论文把这种可微结构作为归纳偏置，用来学习机器人操作策略。ICLR 2022 研讨会论文。"
keywords:
- "线性动力系统"
- "归纳偏置"
- "策略结构"
- "强化学习"
- "模仿学习"
- "机器人操作"
- "稳定性"
- "PyTorch"
share_image: "/cubes/sequenced-lds-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体庭院，机械臂正把圆环套到立柱上。几百个小光点和桌面上的光表示一个线性系统怎样把一切拉向金色的目标，机械手遵循同样的规则"
use_title: "用在你的训练里"
text: "使用 <code>SequencedLDS</code> 时，网络不直接输出动作，而是设定目标，由几个学出来的线性系统轮流把机器人拉过去。不管学到什么，它们都只会向目标收拢。它是普通的 PyTorch 模块，也是 <a href=\"/zh/stagepolicy/\">stagepolicy</a> 工具包的一部分。"
code: |-
  from stagepolicy import SequencedLDS

  policy = SequencedLDS(
      obs=39, act=4, horizon=500,
      # 动作会改变观测里的哪些量：
      # 手的 x, y, z 和夹爪
      state=[0, 1, 2, 3],
      # 每一步改变多少
      scale=[0.01, 0.01, 0.01, -0.1])

  # 五个动作，依次执行
  actions = policy(obs, t)
tested: "三个分阶段的小任务，各训练三次，每次试错一百万步：普通网络九次全部失败，<code>SequencedLDS</code> 成功了五次，其中盖盖子两次，把盒子搬过隔板两次，套圆环一次。用一百条示教数据学习时，它在套圆环上遥遥领先（70%，普通网络 12%），在推物体上落后（73%，普通网络 100%）。"
ask: "请阅读 https://qureshinomaan.github.io/zh/stagepolicy/guide.txt ，安装 stagepolicy，在我的训练脚本里试用 SequencedLDS。每次只发送一个维度的动作，找出 state 和 scale 应该填什么。"
film: "影片里的策略是用这个工具包通过试错学会任务的，在新的起点上成功率为 93%。小光点遵循和机械手一样的规则，只是慢一些。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "由顺序线性动力系统组成的策略是什么意思？"
  a: "网络不直接输出动作，而是输出目标。几个学出来的线性系统 y' = R (y - goal) + push 轮流把机器人拉向目标。R 的构造保证它始终稳定，所以动作平滑，并停在目标上。"
- q: "什么时候适合用它？"
  a: "机械手必须把东西送到一个准确位置的时候，例如把圆环套到立柱上。示教数据充足而任务简单时，普通网络往往就够了。"
- q: "state 和 scale 怎么填？"
  a: "state 是动作会改变的那些观测量的序号，scale 是动作为 1 时每一步改变多少，单位与观测一致。每次只给一个维度发送动作 1，看哪个观测量变了、变了多少，就能填对。"
---
