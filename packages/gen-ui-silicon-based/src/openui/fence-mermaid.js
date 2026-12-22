import React from 'react'
import { Diagram } from '../diagram.js'

export function MermaidFence(props) {
  if (props.streaming || !props.code.trim()) return props.children
  return React.createElement(Diagram, { ...props, key: props.code })
}
