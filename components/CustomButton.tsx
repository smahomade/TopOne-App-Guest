import { TouchableOpacity ,View, Text } from 'react-native'
import React from 'react'

type CustomButtonProps = {
  title: string
  handlePress: () => void
  containerStyles?: string
  textStyles?: string
  isLoading?: boolean
  backgroundColor?: string
  textColor?: string
}

const CustomButton = ({title, handlePress, containerStyles, textStyles = '', isLoading = false, backgroundColor = '#1A1817', textColor = '#F4F1EC' }: CustomButtonProps) => {
  return (

    <TouchableOpacity 
    onPress={handlePress}
    activeOpacity={0.7}
    className= {`rounded-xl min-h-[62px] justify-center items-center 
    ${containerStyles} ${isLoading ? 'opacity-50' : ''}`}
    disabled={isLoading}
    style={{ backgroundColor }}
      
    >

        <Text className ={`px-4 text-center font-psemibold text-lg ${textStyles}`} style={{ color: textColor }}>
          {title}
        
        </Text>
        

    </TouchableOpacity>
  )
}

export default CustomButton