---
layout: "paper-local"
lang: "zh"
paper: "time-indexing"
order: 3
permalink: "/zh/papers/time-indexing/"
title: "时间索引：顺序操作任务中深度强化学习的归纳偏置"
breaks: "时间索引：|顺序操作任务中|深度强化学习的|归纳偏置"
description: "一种简单的策略结构：网络有多个动作头，每段固定的时间由其中一个负责。在 Metaworld 的顺序操作任务上，它优于只有一个输出头的普通策略。IROS 2023 研讨会论文。"
keywords:
- "时间索引"
- "归纳偏置"
- "深度强化学习"
- "多头策略"
- "顺序操作"
- "技能学习"
- "PPO"
- "Metaworld"
- "Stable-Baselines3"
- "机器人操作"
share_image: "/cubes/time-indexing-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体庭院，机械臂旁边的圆桌同时也是一面钟，分成三种颜色。明亮的指针指示时间，也指示现在由策略的哪个动作头负责：第一个去拿盖子，第二个把盖子盖到陶罐上，第三个让机械臂回到原位"
use_title: "用在你的训练里"
text: "<code>TimeIndexed</code> 是一个普通的 PyTorch 模块，带有多个动作头，由时间决定哪一个起作用。训练代码的其他部分都不用改。它是 <a href=\"/zh/stagepolicy/\">stagepolicy</a> 工具包的一部分，里面还有 PPO、模仿学习和四个小练习任务。"
code: |-
  from stagepolicy import TimeIndexed

  policy = TimeIndexed(39, 4, heads=3)
  # t：这一回合已经过去的比例，0 到 1
  action = policy(obs, t)[:, 0]

  # 或者配合 Stable-Baselines3
  from stagepolicy import sb3
  PPO(sb3.TimeIndexedPolicy, sb3.WithTime(env))
tested: "三个分阶段的小任务，各训练三次，每次试错一百万步：普通网络九次全部失败，把时间告诉它也没有用。<code>TimeIndexed</code> 成功了四次：盖盖子三次全部成功，套圆环成功一次。如果有一百条好的示教数据，普通网络也能学会这三个任务中的两个。"
ask: "请阅读 https://qureshinomaan.github.io/zh/stagepolicy/guide.txt ，安装 stagepolicy，把 TimeIndexed 接到我的训练脚本里，其他部分保持不变，然后比较两者的结果。"
film: "影片里的策略是用这个工具包通过试错学会任务的。淡淡的线条表示另外两个动作头会往哪里走。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "为什么 PPO 学习多阶段操作任务时总是卡在一半？"
  a: "同一个网络要先后做完全不同的事情，还得自己发现什么时候该切换。论文给策略配上多个动作头，由时间决定哪一个起作用。Python 里可以直接用 stagepolicy 的 TimeIndexed，它是普通的 PyTorch 模块，也支持 Stable-Baselines3。"
- q: "“时间索引”是什么意思？"
  a: "策略有多个动作头，每个动作头负责一段固定的时间，依次执行，而不是整个任务共用一个输出头。这样每个动作头只需要学会一种基本技能，例如接近或抓取。"
- q: "应该设几个动作头？"
  a: "大致等于任务的阶段数，从 3 个开始比较合适。每个动作头平分一个回合，所以回合长度要和完成任务所需的时间差不多。"
---
