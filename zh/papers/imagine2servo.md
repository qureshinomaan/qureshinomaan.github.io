---
layout: "paper-local"
lang: "zh"
paper: "imagine2servo"
order: 2
permalink: "/zh/papers/imagine2servo/"
title: "Imagine2Servo：由扩散模型生成目标图像的智能视觉伺服"
breaks: "Imagine2Servo：|由扩散模型|生成目标图像的|智能视觉伺服"
description: "Imagine2Servo 让机器人先想象接下来应该看到什么：经过微调的图像编辑扩散模型把当前相机画面和一句文字指令变成下一张子目标图像，视觉伺服再移动机器人，直到相机画面与它一致。不需要事先给出目标图像。IROS 2024（口头报告）。"
keywords:
- "Imagine2Servo"
- "视觉伺服"
- "扩散模型"
- "目标图像生成"
- "子目标"
- "InstructPix2Pix"
- "世界模型"
- "语言指令"
- "机器人操作"
- "具身智能"
- "光流"
share_image: "/cubes/imagine2servo-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体餐厅，里面有一台机械臂。金色方框表示相机接下来应该看到的画面，彩色光表示物体在画面里还要往哪边移动，墙上挂着那张想象出来的画面。底座上写着：go to the cactus（去仙人掌那里）"
use_title: "用在你的机器人上"
text: "<code>Imagine</code> 实现了论文里的循环，图像模型由你来选。模型画出相机接下来应该看到的画面；工具包检查从附近是否真的能看到这样的画面，再移动机器人，直到看到为止；然后模型画下一张。它是 <a href=\"/zh/rtvs/\">rtvs</a> 工具包的一部分。"
code: |-
  from rtvs import Imagine, Setup

  def draw(picture, words):
      ...    # 任意图像编辑模型

  setup = Setup.load("robot.json")
  robot = Imagine(draw, setup)
  while not robot.done:
      v = robot(look(), "go to the red mug")
      send_speeds(v)
tested: "测试时由练习房间代替图像模型画图，并故意把画面弄差一点：8 次全部到达，误差通常是 2 厘米。工具包不带图像模型。<code>rtvs pairs</code> 可以把你的录像变成训练 InstructPix2Pix（论文使用的模型）的图像对，<code>from_diffusers</code> 可以把训练好的模型接进来。目前只在仿真中测试过，还没有上过真机。"
ask: "请阅读 https://qureshinomaan.github.io/zh/rtvs/guide.txt 的第 5 节。由你来当图像模型：拿到画面 now.png，画出离红色杯子再近 20 厘米时看到的样子，用 rtvs possible 检查，再用 rtvs step 告诉我该给机器人发什么指令。"
film: "影片里的“下一张画面”由房间本身渲染，并稍微弄差，用来代替图像模型。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "怎样在自己的机器人上运行 Imagine2Servo？"
  a: "使用 Python 工具包 rtvs 里的 Imagine。你需要准备一个图像编辑模型，例如像论文那样用自己的录像训练 InstructPix2Pix。工具包负责生成训练图像对、检查每张画出来的画面，并移动机器人，直到相机看到它。论文的研究代码在 https://github.com/pranjali-pathre/Imagine2Servo 。"
- q: "图像生成模型怎么能控制机器人？"
  a: "让它想象目标，而不是直接输出动作。在 Imagine2Servo 中，InstructPix2Pix 在示教数据上微调后，根据当前画面和指令画出通往目标途中的下一个视角；视觉伺服控制器 RTVS 再移动机器人，直到相机看到这个视角。两步交替进行，直到想象出来的目标不再变化。"
- q: "Imagine2Servo 是世界模型吗？"
  a: "严格来说不是，但关系很近。它和世界模型一样会预测未来的观测：扩散模型根据当前画面和文字指令生成机器人下一步应该看到的视角。不同的是，它不预测每个可能动作的结果，动作由视觉伺服控制器求出。论文把它称为视觉预见模型。"
- q: "它和视觉-语言-动作（VLA）模型有什么不同？"
  a: "VLA 模型把图像和语言直接映射为机器人动作。Imagine2Servo 把它们映射为下一个子目标的图像，动作交给伺服控制器。机器人移动之前，人可以先看一眼这个子目标是否合理。"
- q: "效果怎么样？"
  a: "在论文的 RLBench 到达任务中，单相机成功率为 0.65，多视角为 0.75，而没有想象子目标的 RTVS 为 0.25。在真实的 xArm7 上，形状分类 10 次成功 8 次，堆叠 10 次成功 7 次。"
---
