---
layout: "paper-local"
lang: "zh"
paper: "skills-from-video-differentiable-physics"
order: 6
permalink: "/zh/papers/skills-from-video-differentiable-physics/"
title: "用近似可微物理从视频中学习物体操作技能"
breaks: "用近似可微物理|从视频中学习|物体操作技能"
description: "只看一段视频，就让机器人学会同样的操作。论文用可微渲染和近似的可微物理，恢复出手和物体在三维空间中的运动，再让机器人照着做。IROS 2022。"
keywords:
- "从视频中学习"
- "可微物理"
- "可微渲染"
- "模仿学习"
- "单目视频"
- "物体操作"
- "机械臂"
- "SAM 2"
share_image: "/cubes/skills-from-video-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体客厅。电视里播放着一只手把一个盒子放到另一个盒子上的视频。桌上发光的方块表示盒子在每个时刻的位置，旁边是一台金色小相机，机械臂重复同样的动作"
use_title: "用在你的机器人上"
text: "<code>watch</code> 看一段有人移动物体的视频，给出机器人可以重复的路径。视频告诉它物体在哪个方向，物理规律告诉它物体有多远：盒子不会悬空，没人拿着的时候会静止不动。视频要先转成掩码，例如用 SAM 2。它是 <a href=\"/zh/tablework/\">tablework</a> 工具包的一部分，只需要 numpy。"
code: |-
  from tablework import Arm, watch

  # masks：1 是手，2 是物体
  # size：物体的尺寸，单位是米
  seen = watch("masks/",
               size=(0.07, 0.07, 0.07))

  # 在你的机器人面前做同样的动作
  way = seen.between(pick, place)
  joints = Arm("franka").follow(way)
tested: "在 200 段合成视频上，误差通常是 4 毫米；如果相机的俯角也要它自己估计，则是 9 毫米。计算大约需要一秒。这是针对盒子和圆柱体的小型重新实现，论文的方法会渲染整个场景，并模拟手和物体的运动，请看<a href=\"https://github.com/petrikvladimir/video_skills_learning_with_approx_physics\">作者的代码</a>。"
ask: "请阅读 https://qureshinomaan.github.io/zh/tablework/guide.txt ，安装 tablework，用 SAM 2 从我的视频里分割出手和盒子，再给出让我的 Franka 做同样动作的关节角。"
film: "电视里的视频是合成的。为了让人看清过程，盒子的位置是一步一步找回来的。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "机器人怎样从一段视频里学会操作？"
  a: "先算出手和物体在空间中的位置，再重复这条路径。单个相机看不出远近，所以论文加入了物理：重力、摩擦和接触只留下物理上可能的运动。研究代码在 https://github.com/petrikvladimir/video_skills_learning_with_approx_physics 。"
- q: "使用 watch 之前要准备什么？"
  a: "每一帧的掩码（手为 1，被移动的物体为 2，它最后放上去的物体为 3），物体的尺寸，以及相机的视角。手机横着拍大约是 65 度，竖着拍大约是 50 度。相机要固定不动，物体保持直立。"
---
